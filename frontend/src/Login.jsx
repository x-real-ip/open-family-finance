import React, { useEffect, useRef, useState } from "react";
import { LogIn, Loader2 } from "lucide-react";
import App from "./App.jsx";
import { auth, UNAUTHORIZED_EVENT } from "./api";
import { LANG, TXT, t, getRuntimeAppTitle } from "./i18n";

// The backend sends the browser back with ?login_error=... when a login fails.
const LOGIN_ERRORS = { expired: "loginErrorExpired", failed: "loginErrorFailed", forbidden: "loginErrorForbidden", unavailable: "loginErrorUnavailable" };

function takeLoginError() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("login_error");
  if (!code) return null;
  params.delete("login_error");
  const rest = params.toString();
  window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
  return TXT[LOGIN_ERRORS[code]] || TXT.loginErrorFailed;
}

/**
 * Shows the app once the backend says who is signed in, or the login screen
 * when AUTH_MODE=oidc and nobody is. With AUTH_MODE none or token the app
 * shows straight away, as before.
 */
export default function AuthGate() {
  const [state, setState] = useState({ phase: "checking" });
  const [error, setError] = useState(takeLoginError);
  const mode = useRef(null);

  useEffect(() => {
    document.title = getRuntimeAppTitle();
    let active = true;
    auth.me()
      .then((me) => {
        if (!active) return;
        mode.current = me.mode;
        setState({ phase: "ready", me });
      })
      // An older backend has no /api/auth/me: show the app, as before.
      .catch(() => active && setState({ phase: "ready", me: { mode: "unknown", user: null } }));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    // A session that ends while the app is open (expired, or signed out in
    // another tab) brings the login screen back.
    const onUnauthorized = () => {
      if (mode.current !== "oidc") return;
      setError(TXT.loginSessionEnded);
      setState((s) => (s.phase === "ready" ? { ...s, me: { ...s.me, user: null } } : s));
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (state.phase === "checking") {
    return <div style={S.page}><style>{SPIN_CSS}</style><Loader2 size={20} className="spin" aria-label={TXT.loading} /></div>;
  }
  const { me } = state;
  if (me.mode === "oidc" && !me.user) return <LoginScreen providerName={me.providerName} error={error} />;

  const signOut = me.mode === "oidc"
    ? async () => {
        let redirect = null;
        try { redirect = await auth.logout(); } catch { /* signed out locally anyway */ }
        window.location.assign(redirect || "/");
      }
    : null;
  return <App user={me.mode === "oidc" ? me.user : null} isAdmin={Boolean(me.admin)} onSignOut={signOut} />;
}

function LoginScreen({ providerName, error }) {
  const [busy, setBusy] = useState(false);
  return (
    <main style={S.page}>
      <style>{SPIN_CSS}</style>
      <div style={S.card}>
        <h1 style={S.h1}>{getRuntimeAppTitle()}</h1>
        <p style={S.lead}>{TXT.loginLead}</p>
        {error && <p role="alert" style={S.error}>{error}</p>}
        <a
          href="/api/auth/oidc/login"
          onClick={() => setBusy(true)}
          style={{ ...S.button, ...(busy ? { opacity: 0.7, pointerEvents: "none" } : {}) }}
        >
          {busy ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
          {t(LANG, "loginWith", { provider: providerName || "SSO" })}
        </a>
      </div>
    </main>
  );
}

// App.jsx defines .spin in its own styles, which aren't on the page yet here.
const SPIN_CSS = "@keyframes off-login-spin { to { transform: rotate(360deg); } } .spin { animation: off-login-spin 1s linear infinite; } @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }";

const S = {
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, boxSizing: "border-box", color: "var(--muted)" },
  card: { width: "100%", maxWidth: 380, background: "var(--card)", color: "var(--ink)", borderRadius: 16, padding: "28px 24px", boxShadow: "0 1px 4px rgba(0,0,0,0.08)", textAlign: "center" },
  h1: { fontFamily: "'Inter', system-ui, sans-serif", fontSize: 26, lineHeight: 1.1, margin: "0 0 8px", fontWeight: 800, letterSpacing: "-0.02em" },
  lead: { margin: "0 0 20px", color: "var(--muted)", fontSize: 14 },
  error: { margin: "0 0 16px", padding: "8px 12px", borderRadius: 8, fontSize: 13, color: "var(--exp)", background: "color-mix(in srgb, var(--exp) 10%, transparent)" },
  button: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", boxSizing: "border-box", padding: "10px 16px", borderRadius: 999, background: "var(--ink)", color: "var(--card)", fontWeight: 600, fontSize: 14, textDecoration: "none" },
};
