import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

// Settings saved in the app (backend/settings.js) go before the web
// container's env.js: they are merged into window.__ENV__ before the app's
// modules load, since those read it once (language, title, paperless).
// When the backend cannot be reached, env.js applies as before.
async function loadPublicConfig() {
  try {
    const res = await fetch("/api/public-config");
    if (!res.ok) return;
    const c = await res.json();
    const env = { ...(window.__ENV__ || {}) };
    if (c.language) env.LANGUAGE = c.language;
    if (c.appTitle) env.APP_TITLE = c.appTitle;
    if (typeof c.paperlessEnabled === "boolean") env.PAPERLESS_ENABLED = String(c.paperlessEnabled);
    window.__ENV__ = env;
  } catch {
    // keep env.js
  }
}

loadPublicConfig()
  .then(() => import("./Login.jsx"))
  .then(({ default: AuthGate }) => {
    createRoot(document.getElementById("root")).render(
      <React.StrictMode>
        <AuthGate />
      </React.StrictMode>
    );
  });
