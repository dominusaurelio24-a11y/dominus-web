# DOMINUS — website assistant backend

Live Gemini AI for the chat widget on the DOMINUS website (`../index.html`).
Same pattern as the Aura backend (`aura-sesion8/server/`): Node/Express,
Gemini key only in an environment variable, never in code and never sent
to the browser.

## What it does

| Route | What it answers |
|---|---|
| `GET /` | Status page |
| `GET /api/health` | `{ status, service, gemini: true/false }` |
| `POST /api/chat` | `{ message, sessionId, lang }` → `{ reply, lang, source: "gemini" }` |

The assistant is NOVA. It answers only about DOMINUS: the 5 services
(Aura, AI assistant on the website, new websites, restoration, legal
pages), the approved prices (A 1.190+90/mes, B 1.090+75/mes, C 990+65/mes;
website cleanup USD 890 one-time), how it works (free analysis first,
demo only if interested), and the real contact details. It never invents
testimonials, clients, figures or promises, and it says clearly when a
question is outside DOMINUS. Full rules in the `SYSTEM_PROMPT` at the
top of `server.js`.

## Run locally

```bash
cd server
npm install
cp .env.example .env    # then add your Gemini key (free, Google AI Studio)
node server.js          # listens on http://localhost:3000
```

Without a key the server still boots: `/api/health` reports
`gemini: false` and `/api/chat` answers 503 — the website widget then
uses its built-in quick answers instead (see `../index.html`, `CHAT_API_URL`).

Verify:

```bash
curl http://localhost:3000/api/health
curl -X POST http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"How much is Plan B?","sessionId":"test1","lang":"en"}'
```

## Deploy to Render (free) — the one step that needs a browser

The site itself is static (GitHub Pages). This backend needs a host
because the Gemini key must stay server-side. Same account and plan
as the Aura backend (`aura-backend`, Render free, Oregon).

1. In the Render dashboard: **New → Web Service → connect the repo
   that holds `dominus-web/`** (or deploy this `server/` folder).
   Use `server/render.yaml` as the blueprint if the dashboard offers it:
   name `dominus-web-assistant`, runtime Node, plan Free,
   build `npm install`, start `node server.js`.
2. In the service's **Environment** tab add `GEMINI_API_KEY` with the
   Gemini key (the same key the Aura backend already uses, or a new
   free one from Google AI Studio: https://aistudio.google.com).
   Never paste the key anywhere else.
3. Deploy, wait for **Live**, and open
   `https://dominus-web-assistant.onrender.com/api/health` — it must say
   `"gemini": true`. Note: Render free services sleep after ~15 min
   of no traffic; the first chat message after a pause can take
   ~30–60 s to wake it up (the widget says so while it waits).
4. Point the website widget at it: in `../index.html` set
   `CHAT_API_URL = "https://dominus-web-assistant.onrender.com/api/chat"`
   (top of the script, clearly marked). The widget also accepts the
   override `window.DOMINUS_CHAT_API`.

Until the backend URL is set, the widget works in quick-answers mode:
it answers the most common questions (prices, services, contact, free
analysis) from the page's own facts and says the live assistant
activates on launch.
