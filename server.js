// Aria voice support — Node server.
// User side:  /           (voice assistant website)
// Admin side: /admin/     (dashboard, conversations, tickets, knowledge base, orders, settings)

import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { initDb, db, save, now, uid } from "./server/db.js";
import { respond } from "./server/brains.js";
import { adminRoutes, isAdmin, handleLogin, handleLogout, handleForgot, handleReset, usingDefaultPassword } from "./server/admin.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, "public");

loadDotEnv(path.join(ROOT, ".env"));
initDb(ROOT);

const PORT = Number(process.env.PORT) || 5180;
// ---------------- sessions ----------------
const sessions = new Map();
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [k, s] of sessions) if (s.lastSeen < cutoff) sessions.delete(k);
}, 5 * 60 * 1000).unref();

function getSession(id) {
  const key = typeof id === "string" && /^[\w-]{8,64}$/.test(id) ? id : crypto.randomUUID();
  let s = sessions.get(key);
  if (!s) sessions.set(key, (s = { id: key, convId: null }));
  s.lastSeen = Date.now();
  return s;
}

function getConversation(session) {
  const d = db();
  let conv = session.convId && d.conversations.find((c) => c.id === session.convId);
  if (!conv) {
    conv = { id: uid("conv-"), startedAt: now(), updatedAt: now(), status: "active", rating: null, messages: [] };
    d.conversations.unshift(conv);
    session.convId = conv.id;
  }
  return conv;
}

// ---------------- chat ----------------
async function handleChat(req, res) {
  const body = await readJson(req).catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 2000) : "";
  if (!text) return json(res, 400, { error: "Missing text" });
  const interrupted = typeof body.interrupted === "string" ? body.interrupted.trim().slice(0, 300) : "";

  const session = getSession(body.sessionId);
  const conv = getConversation(session);
  const settings = db().settings;
  conv.messages.push({ role: "user", text, at: now(), ...(interrupted ? { interrupted: true } : {}) });
  conv.updatedAt = now();
  if (conv.status === "resolved") conv.status = "active";

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });

  const turn = { role: "assistant", text: "", mood: null, tools: [], at: now() };
  const ctrl = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });

  const send = (ev) => {
    if (ev.type === "text") turn.text += ev.text;
    else if (ev.type === "mood") turn.mood = ev.mood;
    else if (ev.type === "tool_start") turn.tools.push(ev.name);
    else if (ev.type === "tool_result" && ev.name === "create_support_ticket" && ev.result?.ticket_id) conv.status = "escalated";
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };
  send({ type: "session", sessionId: session.id });

  try {
    if (!settings.botEnabled) {
      send({ type: "mood", mood: "calm" });
      send({ type: "text", text: settings.offlineMessage });
    } else {
      await respond({ session, conv, text, interrupted, send, signal: ctrl.signal });
    }
    send({ type: "done" });
  } catch (err) {
    if (!ctrl.signal.aborted && err?.name !== "AbortError") {
      console.error("[chat]", err?.status ?? "", err?.message ?? err);
      send({ type: "error", code: "server_error", message: err?.message ?? "Unknown error" });
    }
  } finally {
    if (turn.text.trim() || turn.tools.length) {
      if (ctrl.signal.aborted) turn.interrupted = true;
      turn.text = turn.text.trim();
      conv.messages.push(turn);
    }
    conv.updatedAt = now();
    save();
    res.end();
  }
}

async function handleFeedback(req, res) {
  const body = await readJson(req).catch(() => ({}));
  const s = sessions.get(body?.sessionId);
  const conv = s?.convId && db().conversations.find((c) => c.id === s.convId);
  if (!conv) return json(res, 404, { error: "No conversation" });
  if (!["up", "down"].includes(body.rating)) return json(res, 400, { error: "rating must be up or down" });
  conv.rating = body.rating;
  if (typeof body.comment === "string" && body.comment.trim()) conv.feedback = body.comment.trim().slice(0, 500);
  save();
  json(res, 200, { ok: true });
}

function publicConfig() {
  const s = db().settings;
  return { assistantName: s.assistantName, companyName: s.companyName, greeting: s.greeting, botEnabled: s.botEnabled, defaultVoiceRate: s.defaultVoiceRate, sampleOrders: db().orders.slice(0, 4).map((o) => o.id) };
}

// ---------------- routing ----------------
const routes = [
  ["POST", /^\/api\/chat$/, handleChat],
  ["POST", /^\/api\/feedback$/, handleFeedback],
  ["GET", /^\/api\/config$/, (req, res) => json(res, 200, publicConfig())],
  ["GET", /^\/api\/health$/, (req, res) => json(res, 200, { ok: true })],
  ["POST", /^\/api\/reset$/, async (req, res) => {
    const body = await readJson(req).catch(() => ({}));
    const s = sessions.get(body?.sessionId);
    if (s) {
      const conv = db().conversations.find((c) => c.id === s.convId);
      if (conv && conv.status === "active") conv.status = "resolved";
      sessions.delete(s.id);
      save();
    }
    json(res, 200, { ok: true });
  }],
  ["POST", /^\/api\/admin\/login$/, handleLogin],
  ["POST", /^\/api\/admin\/logout$/, handleLogout],
  ["POST", /^\/api\/admin\/forgot$/, handleForgot],
  ["POST", /^\/api\/admin\/reset$/, handleReset],
];

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const p = url.pathname;

    for (const [method, re, handler] of routes) {
      const m = p.match(re);
      if (m && req.method === method) return await handler(req, res, m, url);
    }

    if (p.startsWith("/api/admin/")) {
      if (!isAdmin(req)) return json(res, 401, { error: "Not signed in" });
      for (const [method, re, handler] of adminRoutes()) {
        const m = p.match(re);
        if (m && req.method === method) return await handler(req, res, m, url);
      }
      return json(res, 404, { error: "Not found" });
    }
    if (p.startsWith("/api/")) return json(res, 404, { error: "Not found" });
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed" });
    return serveStatic(p, req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: "Server error" });
    else res.end();
  }
});

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

async function serveStatic(p, req, res) {
  let rel = decodeURIComponent(p);
  if (rel === "/admin") {
    res.writeHead(301, { Location: "/admin/" });
    return res.end();
  }
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: "Forbidden" });
  const data = await readFile(file).catch(() => null);
  if (!data) return json(res, 404, { error: "Not found" });
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
  res.end(req.method === "HEAD" ? undefined : data);
}

server.listen(PORT, () => {
  console.log(`\n  Aria (user side)   → http://localhost:${PORT}`);
  console.log(`  Admin dashboard    → http://localhost:${PORT}/admin/`);
  if (usingDefaultPassword()) console.log('  Admin password: "lumen-admin" (default; change it in Admin → Assistant settings)');
  console.log("  Forgot the admin password? Use \"Forgot password?\" on the sign-in page; the reset code prints here.");
  console.log("");
});

// ---------------- helpers ----------------
function json(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error("Body too large")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
