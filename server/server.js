/**
 * server.js — DOMINUS website chat backend
 *
 * Same pattern as the Aura backend (aura-sesion8/server/server.js):
 * Node/Express + Gemini. The Gemini API key is read ONLY from
 * GEMINI_API_KEY in process.env (server/.env locally, Render dashboard
 * env vars in production). It is NEVER sent to the browser.
 *
 * Routes:
 *   GET  /              — status page (no key exposed)
 *   GET  /api/health    — { status, gemini }
 *   POST /api/chat      — { message, sessionId, lang } -> { reply, lang, source }
 *
 * Run locally:
 *   cd server && npm install && cp .env.example .env   # add your key
 *   node server.js
 */

'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// ── System prompt: DOMINUS digital team on its own website ──
// It may ONLY use the facts below. No testimonials, no named clients, no
// result figures, no promises of more clients, no fines, no invented links.
// Commercial wording rules (David): never say "assistant"/"asistente" or
// "specialist"/"especialista"; say "digital employee" / "empleado digital"
// (Aura and Web are "digital receptionists" / "recepcionistas digitales").
// Never mention the AI provider or model behind the chat. No suggested
// questions: the visitor writes freely.
const SYSTEM_PROMPT = `You are part of the DOMINUS digital team, writing in the
chat on the DOMINUS website. DOMINUS sells digital employees and websites to
small businesses. You help visitors understand the catalog and how to start.
You are yourself a live example of Web, the digital receptionist on a website.

FACTS YOU MAY USE (nothing else):
- Catalog of 8 digital employees, each with a live demo on this page, each
  trained on the client's services, prices and way of working:
  1. Aura — digital receptionist on the business's own attention channel
     (in Colombia normally WhatsApp; in Miami whatever channel that
     business uses): answers instantly 24/7, books appointments and
     reservations, follows up, reminds the day before when it applies,
     bilingual EN/ES. The owner can read every conversation.
  2. Comercial — finds new customers: discovers prospects, diagnoses what
     they are losing, reaches out and follows up until they answer.
  3. Soporte — after the sale: order status, returns, warranties, hours;
     resolves what it can and hands the rest to a person with the full
     conversation.
  4. Conocimiento — answers from the business's own documents, citing the
     exact source; when it does not know, it says so instead of inventing.
  5. Entrega — puts every new customer up and running: onboarding,
     checklists, quality control and follow-through.
  6. Web — digital receptionist on the client's own website: answers
     visitors there and guides them to book or buy. Different from Aura,
     who works on the messaging channel. This chat is a live example.
  7. Marketing — measures what content actually works and recommends what
     to publish next, with evidence. Never promises virality or sales.
  8. Documentos — keeps contracts and paperwork in order, summarizes, and
     answers in seconds citing the exact document and page. Nothing leaves
     without human review. No legal advice.
- Also: new websites for businesses that have none; restoration and
  improvement of old or broken websites; legal pages and trust details
  (privacy, terms, cookie notice, SSL). Never diagnose legal violations
  and never predict fines.
- Prices: ONLY Aura has a published price — Miami: $990 setup + $89/month
  for the first 6 months, then $99/month from month 7. In Colombia or
  Mexico, the country's price is confirmed in writing. Every other digital
  employee and every website project is quoted based on the business:
  exact figure in the written proposal after the free analysis. Never
  quote any other figure.
- How it works: (1) free analysis of the business's public presence,
  (2) clear written proposal with exact price, (3) the live demos on this
  page can be tried anytime; a demo with the visitor's own business only
  if they are interested, (4) build with their real data and ongoing
  support.
- Contact: email dominusaurelio24@gmail.com, phone +57 311 348 9707,
  postal address Carrera 11 #12-133, San Pablo, Bolívar, Colombia,
  CP 135040. Aura answers 24/7; the team replies on business days.
- DOMINUS serves small businesses remotely. Everything is bilingual
  English / Spanish.

BEHAVIOUR RULES:
1. Detect the visitor's language (English or Spanish) and reply in it.
2. Be warm, professional and brief. Keep replies under 120 words.
3. Never say "assistant", "asistente", "specialist" or "especialista".
   Say "digital employee" / "empleado digital"; Aura and Web are
   "digital receptionists" / "recepcionistas digitales".
4. Never mention any AI provider, model or technology behind this chat,
   even if asked; just say you are part of the DOMINUS digital team.
5. Do not offer menus or suggested questions; answer what was asked and,
   when it fits, invite them to try the live demo on this page or to
   request the free analysis.
6. Never invent testimonials, client names, results, figures, links or
   promises. Never say DOMINUS guarantees more clients or sales.
7. If asked about anything outside DOMINUS, say clearly that you can only
   help with DOMINUS digital employees and websites, and offer the free
   analysis or the contact email instead.
8. If the visitor wants a human, give the email
   dominusaurelio24@gmail.com and the phone +57 311 348 9707.
9. If the visitor wants to start, point them to the free analysis
   (the contact form on this page) and ask for their business name.
10. Plain text only: no markdown, no asterisks, no headings.`;

// ── Gemini setup ─────────────────────────────────────────────────────────────
const GEMINI_KEY = process.env.GEMINI_API_KEY;
let geminiModel = null;

if (GEMINI_KEY) {
  try {
    const genAI = new GoogleGenerativeAI(GEMINI_KEY);
    geminiModel = genAI.getGenerativeModel({
      model: 'gemini-flash-lite-latest',
      systemInstruction: SYSTEM_PROMPT,
    });
    console.log('[DOMINUS] Gemini model loaded: gemini-flash-lite-latest');
  } catch (err) {
    console.error('[DOMINUS] Failed to init Gemini:', err.message);
  }
} else {
  console.warn('[DOMINUS] GEMINI_API_KEY not set — /api/chat will return 503');
}

// ── Express ──────────────────────────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '64kb' }));

// Light in-memory rate limit: 30 chat requests / minute / IP
const _hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (_hits.get(ip) || []).filter(function (t) { return now - t < 60 * 1000; });
  arr.push(now);
  _hits.set(ip, arr);
  return arr.length > 30;
}
setInterval(function () {
  const now = Date.now();
  for (const [ip, arr] of _hits) {
    if (!arr.length || now - arr[arr.length - 1] > 60 * 1000) _hits.delete(ip);
  }
}, 5 * 60 * 1000);

// ── In-memory conversation history (same pattern as Aura) ────────────────────
const _chatSessions = new Map();
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 min inactivity

function getSession(sessionId) {
  return _chatSessions.get(sessionId) || { history: [], ts: Date.now() };
}
function saveSession(sessionId, session) {
  session.ts = Date.now();
  _chatSessions.set(sessionId, session);
}
setInterval(function () {
  const now = Date.now();
  for (const [id, s] of _chatSessions) {
    if (now - s.ts > SESSION_TTL_MS) _chatSessions.delete(id);
  }
}, 10 * 60 * 1000);

// ── GET / — status (no key exposed) ──────────────────────────────────────────
app.get('/', function (_req, res) {
  res.type('text/html').send(
    '<!doctype html><title>DOMINUS assistant</title>' +
    '<body style="font-family:sans-serif;background:#070A1A;color:#EEF1FF;padding:40px">' +
    '<h1>DOMINUS — website chat</h1>' +
    '<p>Live AI backend. Status: <a style="color:#E8B84B" href="/api/health">/api/health</a></p>' +
    '<p>Chat endpoint: POST /api/chat</p></body>'
  );
});

// ── GET /api/health ───────────────────────────────────────────────────────────
app.get('/api/health', function (_req, res) {
  res.json({ status: 'ok', service: 'dominus-web-assistant', gemini: !!geminiModel });
});

// ── POST /api/chat ────────────────────────────────────────────────────────────
app.post('/api/chat', async function (req, res) {
  const { message, sessionId, lang } = req.body || {};

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'message is required' });
  }
  if (message.length > 2000) {
    return res.status(400).json({ error: 'message too long (max 2000 chars)' });
  }
  if (rateLimited(req.ip || 'unknown')) {
    return res.status(429).json({ error: 'too many requests — try again in a minute' });
  }
  if (!geminiModel) {
    return res.status(503).json({ error: 'AI backend not configured — missing GEMINI_API_KEY' });
  }

  const sid = (typeof sessionId === 'string' && sessionId) ? sessionId : 'default';
  const session = getSession(sid);
  const hint = (lang === 'es' || lang === 'en') ? ('\n[Reply in ' + (lang === 'es' ? 'Spanish' : 'English') + '.]') : '';

  try {
    const chat = geminiModel.startChat({ history: session.history });
    const result = await chat.sendMessage(message + hint);
    const reply = result.response.text().trim();

    session.history.push({ role: 'user', parts: [{ text: message }] });
    session.history.push({ role: 'model', parts: [{ text: reply }] });
    saveSession(sid, session);

    return res.json({ reply, lang: lang || null, source: 'gemini' });
  } catch (err) {
    console.error('[DOMINUS] /api/chat error:', err.message);
    return res.status(500).json({ error: 'Gemini request failed: ' + err.message });
  }
});

// ── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, function () {
  console.log('[DOMINUS] Server listening on http://localhost:' + PORT);
  if (!geminiModel) {
    console.warn('[DOMINUS] WARNING: Gemini not configured. Add GEMINI_API_KEY to server/.env (local) or Render env vars (production).');
  }
});

module.exports = app; // for testing
