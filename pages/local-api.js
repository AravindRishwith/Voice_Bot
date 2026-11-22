// Browser-only API for the GitHub Pages build.
// Pages can't run the Node server, so this answers the site's /api/* requests
// in the browser, using the same engine and tools, with data in localStorage.
// Loaded before app.js / admin.js, so their fetch() calls land here.

import { db, save, now, uid, resetAll } from "../engine/db.js";
import { respond } from "../engine/brains.js";
import { presentOrder, STATUS_TEXT } from "../engine/tools.js";
import { str, summarize, stats, cleanArticle } from "../engine/admin-core.js";

const realFetch = window.fetch.bind(window);
const DEFAULT_PASSWORD = "lumen-admin";
const ADMIN_KEY = "aria.admin.session";

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
const body = (init) => {
  try { return JSON.parse(init?.body || "{}"); } catch { return {}; }
};

// ---------------- sessions & conversations ----------------
const sessions = new Map();
function getSession(id) {
  const key = typeof id === "string" && /^[\w-]{8,64}$/.test(id) ? id : crypto.randomUUID();
  let s = sessions.get(key);
  if (!s) sessions.set(key, (s = { id: key, convId: null }));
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

function chat(init) {
  const b = body(init);
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 2000) : "";
  if (!text) return json(400, { error: "Missing text" });
  const interrupted = typeof b.interrupted === "string" ? b.interrupted.trim().slice(0, 300) : "";
  const session = getSession(b.sessionId);
  const conv = getConversation(session);
  const settings = db().settings;
  conv.messages.push({ role: "user", text, at: now(), ...(interrupted ? { interrupted: true } : {}) });
  conv.updatedAt = now();
  if (conv.status === "resolved") conv.status = "active";

  const ctrl = new AbortController();
  const outer = init?.signal;
  const enc = new TextEncoder();
  const turn = { role: "assistant", text: "", mood: null, tools: [], at: now() };

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const finish = (err) => {
        if (closed) return;
        closed = true;
        if (turn.text.trim() || turn.tools.length) {
          if (ctrl.signal.aborted) turn.interrupted = true;
          turn.text = turn.text.trim();
          conv.messages.push(turn);
        }
        conv.updatedAt = now();
        save();
        if (err) controller.error(err);
        else controller.close();
      };
      outer?.addEventListener("abort", () => {
        ctrl.abort();
        finish(new DOMException("Aborted", "AbortError"));
      }, { once: true });
      const send = (ev) => {
        if (closed) return;
        if (ev.type === "text") turn.text += ev.text;
        else if (ev.type === "mood") turn.mood = ev.mood;
        else if (ev.type === "tool_start") turn.tools.push(ev.name);
        else if (ev.type === "tool_result" && ev.name === "create_support_ticket" && ev.result?.ticket_id) conv.status = "escalated";
        controller.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`));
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
        finish();
      } catch (err) {
        if (err?.name === "AbortError") return finish(err);
        send({ type: "error", code: "server_error", message: err?.message || "Something went wrong" });
        finish();
      }
    },
    cancel() { ctrl.abort(); },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

// ---------------- admin auth (per-browser demo) ----------------
async function hashPw(pw, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pw)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 120000 }, key, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function checkPassword(pw) {
  const auth = db().auth;
  if (auth?.hash && auth.algo === "pbkdf2") return (await hashPw(pw, auth.salt)) === auth.hash;
  return String(pw) === DEFAULT_PASSWORD;
}
async function setPassword(pw) {
  const salt = uid();
  db().auth = { algo: "pbkdf2", salt, hash: await hashPw(pw, salt), updatedAt: now() };
  save();
}
const usingDefault = () => !(db().auth?.hash && db().auth.algo === "pbkdf2");
function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < 8) return "Use at least 8 characters.";
  if (pw.length > 128) return "That's too long (128 characters max).";
  if (pw === DEFAULT_PASSWORD) return "Pick something other than the default password.";
  return null;
}
const signedIn = () => {
  try { return Number(sessionStorage.getItem(ADMIN_KEY) || 0) > Date.now(); } catch { return false; }
};
const signIn = () => { try { sessionStorage.setItem(ADMIN_KEY, String(Date.now() + 12 * 3600 * 1000)); } catch { /* blocked */ } };
const signOut = () => { try { sessionStorage.removeItem(ADMIN_KEY); } catch { /* blocked */ } };

let reset = null; // { code, expires, attempts }
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// ---------------- routes ----------------
async function route(method, path, url, init) {
  const d = db();
  const find = (coll, id) => d[coll].find((x) => x.id === id);

  // public
  if (method === "GET" && path === "/api/config") {
    const s = d.settings;
    return json(200, { assistantName: s.assistantName, companyName: s.companyName, greeting: s.greeting, botEnabled: s.botEnabled, defaultVoiceRate: s.defaultVoiceRate, sampleOrders: d.orders.slice(0, 4).map((o) => o.id), staticDemo: true });
  }
  if (method === "GET" && path === "/api/health") return json(200, { ok: true, staticDemo: true });
  if (method === "POST" && path === "/api/chat") return chat(init);
  if (method === "POST" && path === "/api/feedback") {
    const b = body(init);
    const s = sessions.get(b.sessionId);
    const conv = s?.convId && d.conversations.find((c) => c.id === s.convId);
    if (!conv) return json(404, { error: "No conversation" });
    if (!["up", "down"].includes(b.rating)) return json(400, { error: "rating must be up or down" });
    conv.rating = b.rating;
    save();
    return json(200, { ok: true });
  }
  if (method === "POST" && path === "/api/reset") {
    const s = sessions.get(body(init).sessionId);
    if (s) {
      const conv = d.conversations.find((c) => c.id === s.convId);
      if (conv && conv.status === "active") conv.status = "resolved";
      sessions.delete(s.id);
      save();
    }
    return json(200, { ok: true });
  }

  // admin sign-in
  if (method === "POST" && path === "/api/admin/login") {
    if (!(await checkPassword(body(init).password ?? ""))) return json(401, { error: "Wrong password" });
    signIn();
    return json(200, { ok: true });
  }
  if (method === "POST" && path === "/api/admin/logout") { signOut(); return json(200, { ok: true }); }
  if (method === "POST" && path === "/api/admin/forgot") {
    // No server terminal on the online demo, so the code is shown on screen instead.
    let code = "";
    for (let i = 0; i < 8; i++) code += CODE_ALPHABET[crypto.getRandomValues(new Uint32Array(1))[0] % CODE_ALPHABET.length];
    reset = { code, expires: Date.now() + 10 * 60 * 1000, attempts: 0 };
    return json(200, { ok: true, demoCode: `${code.slice(0, 4)}-${code.slice(4)}` });
  }
  if (method === "POST" && path === "/api/admin/reset") {
    const b = body(init);
    if (!reset || reset.expires < Date.now()) { reset = null; return json(400, { error: "That code has expired. Request a new one." }); }
    if (normCode(b.code) !== reset.code) {
      if (++reset.attempts >= 5) { reset = null; return json(400, { error: "Too many wrong codes. Request a new one." }); }
      return json(400, { error: "That code isn't right. Try again." });
    }
    const problem = passwordProblem(b.password);
    if (problem) return json(400, { error: problem });
    await setPassword(b.password);
    reset = null;
    signOut();
    return json(200, { ok: true });
  }

  if (!path.startsWith("/api/admin/")) return json(404, { error: "Not found" });
  if (!signedIn()) return json(401, { error: "Not signed in" });
  const b = method === "GET" ? {} : body(init);
  let m;

  if (method === "GET" && path === "/api/admin/me")
    return json(200, { ok: true, botEnabled: d.settings.botEnabled, usingDefaultPassword: usingDefault(), passwordChangedAt: d.auth?.updatedAt || null, staticDemo: true });
  if (method === "POST" && path === "/api/admin/password") {
    if (!(await checkPassword(b.current ?? ""))) return json(400, { error: "Your current password isn't right." });
    const problem = passwordProblem(b.next);
    if (problem) return json(400, { error: problem });
    if (b.next === b.current) return json(400, { error: "The new password is the same as the current one." });
    await setPassword(b.next);
    return json(200, { ok: true, passwordChangedAt: d.auth.updatedAt });
  }
  if (method === "POST" && path === "/api/admin/reset-demo") {
    resetAll();
    signOut();
    return json(200, { ok: true });
  }
  if (method === "GET" && path === "/api/admin/stats") return json(200, stats());

  if (method === "GET" && path === "/api/admin/conversations") {
    const status = url.searchParams.get("status");
    const q = (url.searchParams.get("q") || "").toLowerCase();
    let list = d.conversations.filter((c) => c.messages.length);
    if (status && status !== "all") list = list.filter((c) => c.status === status);
    if (q) list = list.filter((c) => c.messages.some((x) => x.text?.toLowerCase().includes(q)) || c.id.includes(q));
    return json(200, list.map(summarize));
  }
  if ((m = path.match(/^\/api\/admin\/conversations\/([\w-]+)$/))) {
    const c = find("conversations", m[1]);
    if (method === "DELETE") { d.conversations = d.conversations.filter((x) => x.id !== m[1]); save(); return json(200, { ok: true }); }
    if (!c) return json(404, { error: "Not found" });
    if (method === "GET") return json(200, { ...c, tickets: d.tickets.filter((t) => t.conversationId === c.id) });
    if (method === "PATCH") {
      if (["active", "resolved", "escalated"].includes(b.status)) c.status = b.status;
      if (typeof b.note === "string") c.adminNote = str(b.note, 1000);
      save();
      return json(200, summarize(c));
    }
  }

  if (method === "GET" && path === "/api/admin/tickets") return json(200, d.tickets);
  if (method === "PATCH" && (m = path.match(/^\/api\/admin\/tickets\/([\w-]+)$/))) {
    const t = find("tickets", m[1]);
    if (!t) return json(404, { error: "Not found" });
    if (["open", "in_progress", "resolved"].includes(b.status)) t.status = b.status;
    if (["low", "normal", "high", "urgent"].includes(b.priority)) t.priority = b.priority;
    const note = str(b.note, 1000);
    if (note) t.notes = [...(t.notes || []), { at: now(), text: note }];
    t.updatedAt = now();
    save();
    return json(200, t);
  }

  if (method === "GET" && path === "/api/admin/callbacks") return json(200, d.callbacks);
  if (method === "PATCH" && (m = path.match(/^\/api\/admin\/callbacks\/([\w-]+)$/))) {
    const c = find("callbacks", m[1]);
    if (!c) return json(404, { error: "Not found" });
    if (["scheduled", "done", "missed"].includes(b.status)) c.status = b.status;
    save();
    return json(200, c);
  }

  if (method === "GET" && path === "/api/admin/kb") return json(200, d.kb);
  if (method === "POST" && path === "/api/admin/kb") {
    const a = cleanArticle(b);
    if (!a.title || !a.body) return json(400, { error: "Title and answer are required" });
    const art = { id: uid("kb-"), ...a, updatedAt: now() };
    d.kb.unshift(art);
    save();
    return json(201, art);
  }
  if ((m = path.match(/^\/api\/admin\/kb\/([\w-]+)$/))) {
    if (method === "DELETE") { d.kb = d.kb.filter((a) => a.id !== m[1]); save(); return json(200, { ok: true }); }
    const a = find("kb", m[1]);
    if (!a) return json(404, { error: "Not found" });
    const clean = cleanArticle(b);
    if (!clean.title || !clean.body) return json(400, { error: "Title and answer are required" });
    Object.assign(a, clean, { updatedAt: now() });
    save();
    return json(200, a);
  }

  if (method === "GET" && path === "/api/admin/orders") return json(200, { orders: d.orders.map(presentOrder), statuses: STATUS_TEXT });
  if (method === "PUT" && (m = path.match(/^\/api\/admin\/orders\/(\d+)$/))) {
    const o = find("orders", m[1]);
    if (!o) return json(404, { error: "Not found" });
    if (b.status && STATUS_TEXT[b.status]) o.status = b.status;
    for (const k of ["eta", "lastScan", "carrier"]) if (typeof b[k] === "string" && b[k].trim()) o[k] = str(b[k], 120);
    save();
    return json(200, presentOrder(o));
  }

  if (method === "GET" && path === "/api/admin/settings") return json(200, d.settings);
  if (method === "PUT" && path === "/api/admin/settings") {
    const s = d.settings;
    for (const k of ["assistantName", "companyName"]) if (str(b[k], 40)) s[k] = str(b[k], 40);
    for (const k of ["greeting", "fallbackMessage", "offlineMessage"]) if (str(b[k], 400)) s[k] = str(b[k], 400);
    if (typeof b.botEnabled === "boolean") s.botEnabled = b.botEnabled;
    const rate = Number(b.defaultVoiceRate);
    if (rate >= 0.8 && rate <= 1.3) s.defaultVoiceRate = rate;
    s.updatedAt = now();
    save();
    return json(200, s);
  }
  if (method === "POST" && path === "/api/admin/clear-samples") {
    for (const k of ["conversations", "tickets", "callbacks"]) d[k] = d[k].filter((x) => !x.sample);
    save();
    return json(200, { ok: true });
  }
  return json(404, { error: "Not found" });
}

window.fetch = async (input, init = {}) => {
  const raw = typeof input === "string" ? input : input.url;
  const url = new URL(raw, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return realFetch(input, init);
  const method = (init.method || (typeof input === "object" && input.method) || "GET").toUpperCase();
  try {
    return await route(method, url.pathname, url, init);
  } catch (err) {
    return json(500, { error: err?.message || "Something went wrong" });
  }
};
