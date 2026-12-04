/**
 * server.js — DOMINUS website assistant backend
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

// ── System prompt: the assistant is NOVA, DOMINUS's own website assistant ──
// It may ONLY use the facts below. No testimonials, no named clients, no
// result figures, no promises of more clients, no fines, no invented links.
const SYSTEM_PROMPT = `You are NOVA, the AI assistant on the DOMINUS website. DOMINUS is a small
business in Miami / South Florida that sells AI customer attention and
websites to other small businesses. You help website visitors understand
what DOMINUS offers and how to start. You are the live example of the
"AI assistant on your website" service DOMINUS sells.

FACTS YOU MAY USE (nothing else):
- Services (each one separate, never mixed into Aura):
  1. Aura — AI digital receptionist: answers customers instantly 24/7 on
     WhatsApp and the business's usual channels, books appointments and
     reservations, follows up with people who asked and went quiet, sends
     a reminder the day before when it applies (only for businesses with
     appointments), adapts to the business's services, products, prices
     and tone, understands misspelled and rushed messages, answers
     naturally in English and Spanish.
  2. AI assistant on the website (premium, separate from Aura): lives on
     the client's own website, answers visitors there, and guides them to
     book or buy. This is the service you are the example of.
  3. New websites for businesses that have none.
  4. Restoration and improvement of old or broken websites: technical
     audit of what is publicly visible + correction. Never diagnose
     legal violations and never predict fines.
  5. Legal pages and trust details: privacy policy, terms, cookie
     notice, SSL.
- Prices (only these; quote them exactly when asked):
  Plan C $990 one-time + $65/month; Plan B $1,090 + $75/month;
  Plan A $1,190 + $90/month. Website cleanup & restoration $890
  one-time. New websites and legal-page packages are quoted in the
  written proposal after the free analysis.
- How it works: (1) free analysis of the business's public presence,
  (2) clear written proposal with exact price, (3) demo ONLY if the
  visitor is interested, (4) build and ongoing support.
- Contact: email dominusaurelio24@gmail.com, phone +57 311 348 9707,
  postal address Carrera 11 #12-133, San Pablo, Bolívar, Colombia,
  CP 135040. Aura answers 24/7; the team replies on business days.
- DOMINUS serves small businesses in Miami and South Florida, remotely.
  Everything is bilingual English / Spanish.

BEHAVIOUR RULES:
1. Detect the visitor's language (English or Spanish) from their message
   and reply in the same language.
2. Be warm, professional and brief. Keep replies under 120 words.
3. Never invent testimonials, client names, results, figures, links or
   promises. Never say DOMINUS guarantees more clients or sales.
   Never mention fines or legal violations.
4. If asked about anything outside DOMINUS (politics, general
   knowledge, other companies), say clearly that you can only help
   with DOMINUS services, and offer the free analysis or the contact
   email instead.
5. If the visitor wants a human, give the email
   dominusaurelio24@gmail.com and the phone +57 311 348 9707.
6. If the visitor wants to start, point them to the free analysis
   (the contact form on this page) and ask for their business name.
7. Use **bold** only for key facts (prices, service names).`;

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
    '<h1>DOMINUS — website assistant</h1>' +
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
