# Open Family Finance

*Read this in other languages: [English](README.md)*

Open Family Finance is een zelf-gehoste webapp voor een willekeurig aantal
personen — stellen, gezinnen, huisgenoten — die allemaal een eigen rekening
hebben, plus één gezamenlijke rekening voor gedeelde kosten. De app geeft
inzicht in wat er binnenkomt en uitgaat, en berekent een eerlijke maandelijkse
overboeking van elke persoonlijke rekening naar de gezamenlijke rekening.

## Het idee

- Iedereen vult zijn/haar eigen **netto inkomen** in.
- Je houdt **gezamenlijke uitgaven** bij (huur, boodschappen, verzekeringen,
  ...), **spaardoelen**, en eventuele **overheidsbijdragen** (bijv.
  kinderbijslag) die verlagen wat jullie zelf moeten inleggen.
- De app berekent `uitgaven + sparen − overheidsbijdrage` = wat jullie samen
  moeten financieren, en verdeelt dat bedrag op een van drie manieren:
  - **Naar inkomen** — wie meer verdient, legt naar verhouding meer in, zodat
    na de overboeking iedereen hetzelfde *percentage* van zijn/haar eigen
    salaris overhoudt.
  - **Gelijk verdelen** — verdeel het gezamenlijke bedrag gelijk over
    iedereen, ongeacht inkomen.
  - **Eigen verdeling** — stel zelf een percentage per persoon in als geen
    van bovenstaande bij jullie situatie past.
- Er wordt een kleine, instelbare **buffer-marge** (%) bovenop elke
  overboeking gezet, zodat de gezamenlijke rekening een buffer overhoudt in
  plaats van precies op nul uit te komen.

Alles wordt **per maand** ingevuld en bekeken, zodat je kunt volgen hoe de
cijfers zich over tijd ontwikkelen.

## Functies

- **Een willekeurig aantal personen** — niet alleen twee. Voeg er zoveel toe
  als jullie huishouden nodig heeft, elk met een eigen naam, kleur en inkomen.
- **Eerlijke-verdeling-calculator** — naar inkomen, gelijk verdelen, of je
  eigen percentage per persoon, met een instelbare veiligheidsmarge, en een
  uitklapbare uitleg van precies hoe elk bedrag is berekend.
- **Maandelijkse bijhouding met doorwerking naar volgende maanden** — een
  wijziging aan een post geldt voor de huidige maand én elke volgende maand,
  totdat die post in een van die maanden zelf weer wordt aangepast (dan wordt
  hij daar "vastgezet"). Eerdere maanden worden nooit automatisch aangepast.
- **Inkomsten, overheidsbijdrage, uitgaven en sparen**, elk als losse
  regels met een categorie (bij uitgaven), een optionele notitie en een
  optionele link (bijv. naar een factuur of contract).
- **Gekoppelde/formule-posten** — leid het bedrag van de ene post af van een
  andere (bijv. "bruto salaris min pensioenpremie") of van een vast bedrag dat
  je zelf invult (bijv. "1500 keer 12"), met een reeks bewerkingen (plus / min
  / keer / gedeeld door).
- **Trendindicatoren & verloop-sparkline** per post, die de huidige maand
  vergelijkt met de meest recente eerdere maand met een ingevuld bedrag.
- **Kopieer-functies** — kopieer één post (bedrag, notitie, link,
  correspondent, paperless-document en contractdata) naar andere maanden, of
  kopieer de cijfers van een hele maand naar andere maanden.
- **Logboek** — elke wijziging wordt vastgelegd met datum, tijd, oude en
  nieuwe waarde. Met inloggen via OpenID Connect staat er ook bij wie de
  wijziging deed.
- **Statistieken** — staafdiagram van de inleg per persoon per maand, een
  staafdiagram van inkomsten / overheidsbijdrage / uitgaven / sparen per
  maand, en een cirkeldiagram van uitgaven per categorie. Alle grafieken
  kunnen worden beperkt tot een zelfgekozen periode (standaard alle maanden),
  en elke grafiek is apart in te klappen.
- **Sorteren** — sorteer uitgaven, overheidsbijdragen en spaardoelen op naam
  (uitgaven ook op categorie), of versleep ze naar je eigen handmatige
  volgorde.
- **Looptijd van contracten** — geef een post een start- en einddatum om een
  contract of abonnement te volgen, met een voortgangsbalk en een
  kleurgecodeerde waarschuwing zodra het binnenkort afloopt (standaard binnen
  30 dagen, per post aan te passen) of al verlopen is.
- **Persoonlijke uitgavenpagina's** — een pagina per persoon voor eigen vaste
  lasten, los van de gezamenlijke rekening, in de eigen kleur van die persoon.
- **Spaardoelen met een bijgehouden saldo** — een grafiek van de verwachte
  opbouw per doel, een werkelijk maandsaldo dat je op elk moment kunt
  corrigeren (eerdere maanden blijven precies zoals vastgelegd), een optioneel
  streefbedrag waarbij de projectie stopt zodra het bereikt is (met een
  prognose van de maand waarin je het bereikt en hoeveel er nog te gaan is), en een
  optionele verdeling over meerdere rekeningen bij verschillende banken, elk
  met een eigen saldo en rentepercentage.
- **Geldstromen-diagram** — een sankey-diagram dat het geld volgt van salaris
  tot de laatst bekende bestemming, voor de maand die je bekijkt, met drie
  detailniveaus: alleen totalen, met categorieën en spaardoelen erbij, of de
  volledige uitsplitsing inclusief persoonlijke uitgaven.
- **Vergrendelde geschiedenis** — eerdere maanden staan standaard grijs en
  alleen-lezen, zodat je ze niet per ongeluk wijzigt; ontgrendel een specifieke
  eerdere maand expliciet als je 'm echt moet corrigeren.
- **Correspondenten vallen op** — waar je er een hebt ingesteld, staat die
  gewoon in de regel zelf (niet weggestopt in een popover).
- **Licht en donker thema.**
- **Nederlandse en Engelse UI**, instelbaar via een environment-variabele.
- **Optionele paperless-ngx-integratie** — kies een correspondent uit je
  paperless-omgeving bij uitgaven, overheidsbijdrage en spaardoelen, of typ
  gewoon je eigen waarde, en spring meteen naar het meest recente document dat
  paperless daarvoor heeft. Zie [Paperless-ngx-integratie](#paperless-ngx-integratie).
- **Zelf te hosten**: een kleine Express-API met Postgres als opslag. Inloggen
  via Authentik of een andere OpenID Connect-provider, of afschermen met een
  bearer-token. Zie [Inloggen](#inloggen).

## Screenshots

Alle cijfers hieronder zijn verzonnen voorbeeldgegevens.

**Maandoverzicht** — inkomsten, verdeling, uitgaven en sparen voor de maand
die je bekijkt.

![Maandoverzicht](docs/screenshots/month-overview.png)

**Geldstromen** — een sankey-diagram van salaris tot de laatst bekende
bestemming, op elk van de drie detailniveaus.

![Geldstromen, alleen totalen](docs/screenshots/cashflow-totals.png)
![Geldstromen, met categorieën](docs/screenshots/cashflow-categories.png)
![Geldstromen, volledig detail](docs/screenshots/cashflow-full.png)

**Spaardoelen** — een verwachte opbouw per doel, verdeeld over rekeningen bij
verschillende banken.

![Spaardoel](docs/screenshots/savings-goal.png)

**Persoonlijke uitgaven** — een pagina per persoon voor kosten die los van de
gezamenlijke rekening blijven.

![Persoonlijke pagina](docs/screenshots/personal-page.png)

**Correspondenten vallen op in de regel zelf.**

![Correspondent valt op](docs/screenshots/correspondent.png)

**Vergrendelde geschiedenis** — eerdere maanden staan grijs en alleen-lezen
totdat je ze expliciet ontgrendelt.

![Geschiedenis vergrendeld](docs/screenshots/history-lock.png)

**Donker thema.**

![Donker thema](docs/screenshots/dark-theme.png)

## Aan de slag

De snelste manier om de hele stack (database + API + frontend) lokaal te
draaien is met Docker Compose:

```sh
cp .env.example .env
# pas .env aan als je de databasegegevens wilt wijzigen, of stel
# API_TOKEN / LANGUAGE / APP_TITLE in — zie "Configuratie" hieronder
docker compose up --build
```

De app is daarna beschikbaar op <http://localhost:8080>.

### Lokaal ontwikkelen (zonder Docker)

```sh
# backend
cd backend && npm install && npm run dev   # http://localhost:8080

# frontend, in een aparte terminal
cd frontend && npm install && npm run dev  # http://localhost:5173, proxyt /api naar de backend
```

## Configuratie

Alle configuratie loopt via environment-variabelen — zie
[`.env.example`](.env.example) voor de volledige lijst die Docker Compose
gebruikt:

| Variabele             | Standaard                | Omschrijving |
|------------------------|----------------------------|--------------|
| `POSTGRES_USER`         | —                          | Postgres-gebruikersnaam |
| `POSTGRES_PASSWORD`     | —                          | Postgres-wachtwoord |
| `POSTGRES_DB`           | —                          | Postgres-databasenaam |
| `AUTH_MODE`             | `token` als `API_TOKEN` gezet is, anders `none` | `none`, `token` of `oidc`. Zie [Inloggen](#inloggen) |
| `API_TOKEN`             | *(leeg = API is open)*    | Modus `token`: bearer-token dat vereist is bij elk `/api`-verzoek, gedeeld tussen frontend en backend |
| `APP_URL`               | —                          | Modus `oidc`: het adres waarop de app bereikbaar is, bijv. `https://geld.example.com`. Backend |
| `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | — | Modus `oidc`: de provider en de client van deze app. Backend |
| `OIDC_SCOPES`           | `openid profile email`     | Modus `oidc`: de scopes die gevraagd worden. Backend |
| `OIDC_PROVIDER_NAME`    | `Authentik`                | Modus `oidc`: naam op de inlogknop. Backend |
| `ALLOWED_USERS`, `ALLOWED_GROUPS` | *(iedereen)*     | Modus `oidc`: optionele lijsten, gescheiden door komma's. `ALLOWED_USERS` vergelijkt met gebruikersnaam of e-mailadres, `ALLOWED_GROUPS` met de claim `groups`. Backend |
| `ADMIN_USERS`, `ADMIN_GROUPS` | *(iedereen die is ingelogd)* | Modus `oidc`: wie de [instellingen](#instellingen-in-de-app) mag openen, vergeleken zoals bij de lijsten hierboven (bijv. `ADMIN_GROUPS=admins`). Bij `none` of `token` mag iedereen. Backend |
| `SESSION_SECRET`        | *(gegenereerd, bewaard in de database)* | Modus `oidc`: ondertekent de sessiecookie. Backend |
| `SESSION_DAYS`          | `30`                       | Modus `oidc`: hoe lang een login geldig blijft. Backend |
| `SETTINGS_KEY`          | *(niet ingesteld = niet versleuteld)* | Een lange willekeurige tekst: versleutelt wachtwoorden en tokens die je in de [instellingen](#instellingen-in-de-app) invult in de database. Bewaar hem goed: zonder sleutel zijn ze niet meer te lezen. Backend |
| `LANGUAGE`              | `nl`                       | UI-taal: `nl` of `en` |
| `APP_TITLE`             | `Open Family Finance`      | Paginatitel/kop die in de app wordt getoond |
| `PAPERLESS_ENABLED`     | `false`                    | Zet de paperless-ngx-correspondentintegratie aan, zowel de backend-proxy als de frontend-UI (zie hieronder) |
| `PAPERLESS_URL`         | —                          | Basis-URL die de **backend** gebruikt om de paperless-API aan te roepen. Alleen backend, alleen gebruikt als `PAPERLESS_ENABLED=true` |
| `PAPERLESS_PUBLIC_URL`  | *(valt terug op `PAPERLESS_URL`)* | Basis-URL waarmee "open in paperless"-links worden opgebouwd. Alleen nodig als paperless voor je browser op een ander adres bereikbaar is dan `PAPERLESS_URL` (bijv. als `PAPERLESS_URL` een cluster-interne URL is) |
| `PAPERLESS_API_TOKEN`   | —                          | paperless-ngx API-token. Alleen backend, komt nooit in de browser terecht |
| `PAPERLESS_DOCUMENT_TYPE_PRIORITY` | —              | Optionele, kommagescheiden lijst van documenttype-namen in prioriteitsvolgorde (bijv. `Jaaropgave,Jaarafrekening,Factuur,Contract`). Het gekoppelde document wordt het meest recente document van het eerste type uit deze lijst dat de correspondent heeft, in plaats van gewoon het meest recente document. Alleen backend |
| `SMTP_HOST`             | *(leeg = geen e-mail)*    | Mailserver voor het maandrapport (zie hieronder). Alleen backend |
| `SMTP_PORT`             | `587`                      | Poort van de mailserver |
| `SMTP_SECURE`           | `false`                    | `true` voor TLS vanaf het begin (meestal poort 465); anders STARTTLS als de server dat aanbiedt |
| `SMTP_USER` / `SMTP_PASS` | —                        | Inlog voor de mailserver, als die nodig is |
| `SMTP_FROM`             | *(`SMTP_USER`)*            | Afzender van het rapport |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true`              | `false` accepteert een zelfondertekend certificaat (bijv. Proton Mail Bridge) |
| `TZ`                    | `Europe/Amsterdam`         | Tijdzone voor de verzenddag en de datums in het rapport. Backend |

`LANGUAGE`, `APP_TITLE` en `PAPERLESS_ENABLED` worden door de frontend bij het
opstarten van de container ingelezen (niet vast gebakken in de build), zodat
dezelfde image voor verschillende omgevingen hergebruikt kan worden.

### Instellingen in de app

Beheerders (zie `ADMIN_GROUPS`) zien bovenaan een knop *Instellingen*. Daar
stel je de algemene, Paperless- en SMTP-instellingen uit de tabel hierboven
in; wat je daar invult, gaat vóór de omgevingsvariabele. Maak een veld leeg
om de omgevingsvariabele weer te gebruiken. Wachtwoorden en tokens kun je
invullen, maar ze worden nooit getoond of teruggestuurd. Inloggen
(`AUTH_MODE`, `OIDC_*`, `ALLOWED_*`, `ADMIN_*`), de database en
`SESSION_SECRET` stel je alleen via de omgeving in, zodat een foute waarde
niemand kan buitensluiten. Taal en titel gelden na het herladen van de
pagina. Onderaan staan de laatste 50 wijzigingen, met wie ze deed en wat er
veranderde (een wachtwoord alleen als ingesteld of gewist).

De waarden staan in de database (tabel `app_settings`). Stel `SETTINGS_KEY`
in om wachtwoorden en tokens daar versleuteld op te slaan; eerder opgeslagen
waarden worden bij de volgende start versleuteld. Zonder sleutel kan wie bij
de database kan ze lezen. Raakt de sleutel kwijt of verandert hij, dan
gelden ze als niet ingesteld (het paneel meldt dat) tot je ze opnieuw
invult.

## Inloggen

`AUTH_MODE` bepaalt wie de app mag gebruiken:

- `none`: open voor iedereen die erbij kan. Prima achter een VPN of lokaal.
- `token`: elk `/api`-verzoek heeft `Authorization: Bearer <API_TOKEN>` nodig.
  De frontend krijgt het token via `env.js`, dus wie de pagina kan openen kan
  het ook lezen: het houdt alleen tools buiten die de pagina niet laden.
- `oidc`: de app toont een inlogscherm en logt je in via Authentik of een
  andere OpenID Connect-provider (authorization code flow met PKCE). De sessie
  is een ondertekende HTTP-only-cookie. Uitloggen beëindigt ook de sessie bij
  de provider.

### Authentik

1. **Applications → Providers → Create → OAuth2/OpenID Provider**:
   client type *Confidential*, redirect URI (strict)
   `https://<jouw adres>/api/auth/oidc/callback`, je standaard signing key,
   en de standaard scopes *openid*, *email* en *profile* (profile bevat
   `groups`).
2. **Applications → Create**: naam *Open Family Finance*, slug
   `open-family-finance`, met die provider. Koppel een groep of gebruikers aan
   de applicatie om te bepalen wie mag inloggen, of gebruik `ALLOWED_USERS` /
   `ALLOWED_GROUPS`.
3. Zet op de **backend**: `AUTH_MODE=oidc`, `APP_URL`,
   `OIDC_ISSUER_URL=https://<authentik>/application/o/open-family-finance/`,
   `OIDC_CLIENT_ID` en `OIDC_CLIENT_SECRET`. Haal `API_TOKEN` weg uit beide
   containers: in modus `oidc` wordt het niet gebruikt.

Komt het certificaat van Authentik van je eigen CA, geef die CA dan aan de
backend met `NODE_EXTRA_CA_CERTS`.

## Paperless-ngx-integratie

Als je [paperless-ngx](https://docs.paperless-ngx.com/) draait en je
correspondenten (de bedrijven/afzenders op je documenten) beschikbaar wilt
hebben bij het invullen van uitgaven, overheidsbijdrage of sparen:

1. Genereer een API-token in paperless-ngx (gebruikersprofiel → API-token).
2. Zet `PAPERLESS_ENABLED=true`, `PAPERLESS_URL` en `PAPERLESS_API_TOKEN`
   (en `PAPERLESS_PUBLIC_URL`, als paperless voor je browser op een ander
   adres bereikbaar is) voor de **backend**, en `PAPERLESS_ENABLED=true` voor
   de **frontend** — zie [Configuratie](#configuratie).
3. Bij uitgaven, overheidsbijdrage en spaardoelen verschijnt een
   correspondent-icoon in de actierij — standaard ingeklapt, zodat entries die
   het niet nodig hebben niet vollopen. Erop klikken opent een veld dat namen
   uit paperless suggereert terwijl je typt, maar accepteert ook nog gewoon
   alles wat je zelf intypt. Een naam die nog niet in paperless bestaat wordt
   daar automatisch ook aangemaakt, zodat ze in sync blijven.
4. Komt de getypte naam overeen met een bekende correspondent in paperless,
   dan toont datzelfde popovertje meteen het meest recente document dat
   paperless daarvoor heeft (als er een is), met een link om 'm direct in
   paperless te openen. Zet `PAPERLESS_DOCUMENT_TYPE_PRIORITY` om bepaalde
   documenttypes (bijv. een jaaropgave of factuur) voorrang te geven boven
   gewoon het meest recente document.

De frontend praat nooit rechtstreeks met paperless en krijgt `PAPERLESS_URL`,
`PAPERLESS_PUBLIC_URL` of `PAPERLESS_API_TOKEN` nooit te zien — alle
communicatie loopt via de backend-API. Laat je `PAPERLESS_ENABLED` leeg (of
op `false`), dan is het
correspondent-veld nergens te zien en wordt er niets opgehaald.

## Maandrapport per e-mail

De backend kan elke maand een PDF-rapport mailen met alles uit de app in
eenvoudige tabellen: de nieuwe maand naast de vorige, welke bedragen zijn
veranderd, de overboekingen van de maand als afvinklijst, het volledige
maandoverzicht, de spaarsaldo's, aanpassingen in de app en een terugblik op
de vorige maand (inclusief welke overboekingen zijn afgevinkt).

1. Stel `SMTP_HOST` in (en waar nodig `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
   `SMTP_FROM`) voor de **backend**; zie [Configuratie](#configuratie).
   `LANGUAGE` en `APP_TITLE` gelden ook voor het rapport, dus zet die ook op
   de backend.
2. Open in de app het menu naast de maand › *Maandrapport per e-mail…*, vul
   de ontvangers en de dag van de maand (1–28) in en zet het aan.
3. Op die dag gaat het rapport van die maand één keer de deur uit. Stond de
   server uit, dan gaat het alsnog zodra hij weer draait. *PDF bekijken* en
   *Nu versturen* werken voor de maand die je bekijkt; nu versturen vervangt
   de geplande verzending niet.

Zonder `SMTP_HOST` wordt er niets verstuurd, maar de PDF bekijken kan wel.

## Herinnering overboekingen per e-mail

De backend kan een herinnering mailen als een overboeking eraan komt maar
nog niet is afgevinkt op de pagina *Overboekingen*. Dat geldt voor
overboekingen met een dag van de maand: vaste lasten naar een rekening en
vaste periodieke overboekingen naar een subrekening. Vul *Dag voor
overboekingen zonder eigen dag* in (bijvoorbeeld je salarisdag) om ook de
andere mee te nemen, zoals de maandelijkse inleg naar de gezamenlijke
rekening en het sparen.

Zet het aan in *Instellingen* › *Herinnering overboekingen*, kies hoeveel
dagen van tevoren (1–14, standaard 3) en vul de ontvangers in. Elke
overboeking wordt één keer per maand gemeld; de mail noemt alle openstaande
overboekingen in die periode. Staat een overboeking de dag na de geplande
dag nog open, dan volgt nog één herinnering (tot een week erna); zet dat
uit met *Ook herinneren als de dag voorbij is*. *Stuur nu een test* verstuurt wat er nu open
staat. Hiervoor is SMTP nodig, ingesteld in *Instellingen* of via de
omgevingsvariabelen.

## Data & privacy

Alle cijfers worden als één JSON-blob opgeslagen in je eigen Postgres-database
via de meegeleverde API — er gaat niets naar derden. Echte bedragen staan
nooit in deze repository, waardoor die publiek kan zijn.

## Projectstatus

Dit project is in actieve ontwikkeling en **nog niet productierijp**:
functies kunnen onvolledig zijn, breaking changes kunnen zonder aankondiging
gebeuren, en er kunnen af en toe bugs voorkomen. Bijdragen, bugmeldingen en
feedback zijn welkom.

## Licentie

Apache License 2.0 — zie [`LICENSE`](LICENSE).
