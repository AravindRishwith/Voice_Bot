// Admin auth + API. Session cookie is HttpOnly + SameSite=Strict; write routes require JSON bodies.

import crypto from "node:crypto";
import { db, save, now, uid } from "./db.js";
import { presentOrder, STATUS_TEXT } from "./tools.js";

const TOKENS = new Map(); // token -> expiresAt
const TTL = 12 * 60 * 60 * 1000;
const COOKIE = "aria_admin";
const DEFAULT_PASSWORD = "lumen-admin";

// ---------------- passwords ----------------
// A password set from the dashboard is stored as a salted scrypt hash in data/db.json and wins.
// Otherwise ADMIN_PASSWORD from .env is used, and failing that the default.
const hashWith = (pw, salt) => crypto.scryptSync(String(pw), salt, 64);

function checkPassword(pw) {
  const auth = db().auth;
  if (auth?.hash) return crypto.timingSafeEqual(hashWith(pw, auth.salt), Buffer.from(auth.hash, "hex"));
  const given = Buffer.from(String(pw ?? ""));
  const want = Buffer.from(process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

function setPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  db().auth = { salt, hash: hashWith(pw, salt).toString("hex"), updatedAt: now() };
  save();
}

export const usingDefaultPassword = () => !db().auth?.hash && !process.env.ADMIN_PASSWORD;

function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < 8) return "Use at least 8 characters.";
  if (pw.length > 128) return "That's too long (128 characters max).";
  if (pw === DEFAULT_PASSWORD) return "Pick something other than the default password.";
  return null;
}

// Sign out every session except (optionally) the one making the change.
function endOtherSessions(keepToken) {
  for (const t of TOKENS.keys()) if (t !== keepToken) TOKENS.delete(t);
}

// ---------------- forgot password: one-time code shown in the server terminal ----------------
let reset = null; // { code, expires, created, attempts }
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I lookalikes
const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
}

export function isAdmin(req) {
  const t = cookies(req)[COOKIE];
  const exp = t && TOKENS.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { TOKENS.delete(t); return false; }
  return true;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size > 64 * 1024) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}

const send = (res, status, obj, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(obj));
};

export async function handleLogin(req, res) {
  const body = await readBody(req).catch(() => ({}));
  if (!checkPassword(body?.password ?? "")) {
    await new Promise((r) => setTimeout(r, 500)); // slow down guessing
    return send(res, 401, { error: "Wrong password" });
  }
  const token = crypto.randomBytes(24).toString("hex");
  TOKENS.set(token, Date.now() + TTL);
  send(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}` });
}

export function handleLogout(req, res) {
  const t = cookies(req)[COOKIE];
  if (t) TOKENS.delete(t);
  send(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
}

// Step 1 of "Forgot password?": print a one-time code where only the server's owner can see it.
export function handleForgot(req, res) {
  if (reset && Date.now() - reset.created < 60 * 1000 && reset.expires > Date.now()) {
    return send(res, 200, { ok: true, alreadySent: true });
  }
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  reset = { code, created: Date.now(), expires: Date.now() + 10 * 60 * 1000, attempts: 0 };
  const shown = `${code.slice(0, 4)}-${code.slice(4)}`;
  console.log("\n  ┌──────────────────────────────────────────────┐");
  console.log(`  │  Aria admin password reset code: ${shown}   │`);
  console.log("  │  Valid for 10 minutes. Ignore if not you.    │");
  console.log("  └──────────────────────────────────────────────┘\n");
  send(res, 200, { ok: true });
}

// Step 2: code + new password.
export async function handleReset(req, res) {
  const body = await readBody(req).catch(() => ({}));
  if (!reset || reset.expires < Date.now()) {
    reset = null;
    return send(res, 400, { error: "That code has expired. Request a new one." });
  }
  const given = Buffer.from(normCode(body?.code).padEnd(8, "_").slice(0, 8));
  const ok = crypto.timingSafeEqual(given, Buffer.from(reset.code));
  if (!ok) {
    reset.attempts++;
    await new Promise((r) => setTimeout(r, 500));
    if (reset.attempts >= 5) {
      reset = null;
      return send(res, 400, { error: "Too many wrong codes. Request a new one." });
    }
    return send(res, 400, { error: "That code isn't right. Check the server terminal and try again." });
  }
  const problem = passwordProblem(body?.password);
  if (problem) return send(res, 400, { error: problem });
  setPassword(body.password);
  reset = null;
  endOtherSessions();
  console.log("  Admin password was reset from the sign-in page.");
  send(res, 200, { ok: true });
}

// ---------------- helpers ----------------
const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function summarize(c) {
  const firstUser = c.messages.find((m) => m.role === "user");
  const last = [...c.messages].reverse().find((m) => m.role === "assistant");
  return {
    id: c.id,
    startedAt: c.startedAt,
    updatedAt: c.updatedAt,
    status: c.status,
    rating: c.rating,
    sample: !!c.sample,
    turns: c.messages.filter((m) => m.role === "user").length,
    preview: firstUser?.text?.slice(0, 120) || "",
    lastMood: last?.mood || null,
    tools: [...new Set(c.messages.flatMap((m) => m.tools || []))],
  };
}

function stats() {
  const d = db();
  const convs = d.conversations.filter((c) => c.messages.some((m) => m.role === "user"));
  const total = convs.length;
  const today = dayKey(new Date().toISOString());
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const t = new Date();
    t.setDate(t.getDate() - i);
    days.push({ date: dayKey(t.toISOString()), label: t.toLocaleDateString("en-US", { weekday: "short" }), count: 0, escalated: 0 });
  }
  const byDay = Object.fromEntries(days.map((x) => [x.date, x]));
  const moods = {};
  const tools = {};
  let up = 0, down = 0, escalated = 0, turns = 0;
  for (const c of convs) {
    const k = dayKey(c.startedAt);
    if (byDay[k]) { byDay[k].count++; if (c.status === "escalated") byDay[k].escalated++; }
    if (c.rating === "up") up++;
    if (c.rating === "down") down++;
    if (c.status === "escalated") escalated++;
    turns += c.messages.filter((m) => m.role === "user").length;
    for (const m of c.messages) {
      if (m.mood) moods[m.mood] = (moods[m.mood] || 0) + 1;
      for (const t of m.tools || []) tools[t] = (tools[t] || 0) + 1;
    }
  }
  return {
    totals: {
      conversations: total,
      today: convs.filter((c) => dayKey(c.startedAt) === today).length,
      resolutionRate: total ? Math.round(((total - escalated) / total) * 100) : 0,
      escalations: escalated,
      csat: up + down ? Math.round((up / (up + down)) * 100) : null,
      ratings: up + down,
      avgTurns: total ? +(turns / total).toFixed(1) : 0,
      openTickets: d.tickets.filter((t) => t.status !== "resolved").length,
      urgentTickets: d.tickets.filter((t) => t.status !== "resolved" && (t.priority === "urgent" || t.priority === "high")).length,
      scheduledCallbacks: d.callbacks.filter((c) => c.status === "scheduled").length,
    },
    days,
    moods: Object.entries(moods).sort((a, b) => b[1] - a[1]).map(([mood, count]) => ({ mood, count })),
    tools: Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([tool, count]) => ({ tool, count })),
    recent: d.conversations.slice(0, 6).map(summarize),
    hasSamples: ["conversations", "tickets", "callbacks"].some((k) => d[k].some((x) => x.sample)),
  };
}

// ---------------- routes ----------------
export function adminRoutes() {
  const d = () => db();
  const find = (coll, id) => d()[coll].find((x) => x.id === id);

  return [
    ["GET", /^\/api\/admin\/me$/, (req, res) => send(res, 200, { ok: true, botEnabled: d().settings.botEnabled, usingDefaultPassword: usingDefaultPassword(), passwordChangedAt: d().auth?.updatedAt || null })],

    // change password while signed in (needs the current one); other sessions are signed out
    ["POST", /^\/api\/admin\/password$/, async (req, res) => {
      const b = await readBody(req).catch(() => ({}));
      if (!checkPassword(b?.current ?? "")) {
        await new Promise((r) => setTimeout(r, 500));
        return send(res, 400, { error: "Your current password isn't right." });
      }
      const problem = passwordProblem(b?.next);
      if (problem) return send(res, 400, { error: problem });
      if (b.next === b.current) return send(res, 400, { error: "The new password is the same as the current one." });
      setPassword(b.next);
      endOtherSessions(cookies(req)[COOKIE]);
      send(res, 200, { ok: true, passwordChangedAt: d().auth.updatedAt });
    }],
    ["GET", /^\/api\/admin\/stats$/, (req, res) => send(res, 200, stats())],

    // conversations
    ["GET", /^\/api\/admin\/conversations$/, (req, res, m, url) => {
      const status = url.searchParams.get("status");
      const q = (url.searchParams.get("q") || "").toLowerCase();
      let list = d().conversations.filter((c) => c.messages.length);
      if (status && status !== "all") list = list.filter((c) => c.status === status);
      if (q) list = list.filter((c) => c.messages.some((msg) => msg.text?.toLowerCase().includes(q)) || c.id.includes(q));
      send(res, 200, list.map(summarize));
    }],
    ["GET", /^\/api\/admin\/conversations\/([\w-]+)$/, (req, res, m) => {
      const c = find("conversations", m[1]);
      if (!c) return send(res, 404, { error: "Not found" });
      const tickets = d().tickets.filter((t) => t.conversationId === c.id);
      send(res, 200, { ...c, tickets });
    }],
    ["PATCH", /^\/api\/admin\/conversations\/([\w-]+)$/, async (req, res, m) => {
      const c = find("conversations", m[1]);
      if (!c) return send(res, 404, { error: "Not found" });
      const b = await readBody(req).catch(() => ({}));
      if (["active", "resolved", "escalated"].includes(b.status)) c.status = b.status;
      if (typeof b.note === "string") c.adminNote = str(b.note, 1000);
      save();
      send(res, 200, summarize(c));
    }],
    ["DELETE", /^\/api\/admin\/conversations\/([\w-]+)$/, (req, res, m) => {
      d().conversations = d().conversations.filter((c) => c.id !== m[1]);
      save();
      send(res, 200, { ok: true });
    }],

    // tickets
    ["GET", /^\/api\/admin\/tickets$/, (req, res) => send(res, 200, d().tickets)],
    ["PATCH", /^\/api\/admin\/tickets\/([\w-]+)$/, async (req, res, m) => {
      const t = find("tickets", m[1]);
      if (!t) return send(res, 404, { error: "Not found" });
      const b = await readBody(req).catch(() => ({}));
      if (["open", "in_progress", "resolved"].includes(b.status)) t.status = b.status;
      if (["low", "normal", "high", "urgent"].includes(b.priority)) t.priority = b.priority;
      const note = str(b.note, 1000);
      if (note) t.notes = [...(t.notes || []), { at: now(), text: note }];
      t.updatedAt = now();
      save();
      send(res, 200, t);
    }],

    // callbacks
    ["GET", /^\/api\/admin\/callbacks$/, (req, res) => send(res, 200, d().callbacks)],
    ["PATCH", /^\/api\/admin\/callbacks\/([\w-]+)$/, async (req, res, m) => {
      const c = find("callbacks", m[1]);
      if (!c) return send(res, 404, { error: "Not found" });
      const b = await readBody(req).catch(() => ({}));
      if (["scheduled", "done", "missed"].includes(b.status)) c.status = b.status;
      save();
      send(res, 200, c);
    }],

    // knowledge base
    ["GET", /^\/api\/admin\/kb$/, (req, res) => send(res, 200, d().kb)],
    ["POST", /^\/api\/admin\/kb$/, async (req, res) => {
      const b = await readBody(req).catch(() => ({}));
      const article = cleanArticle(b);
      if (!article.title || !article.body) return send(res, 400, { error: "Title and answer are required" });
      const a = { id: uid("kb-"), ...article, updatedAt: now() };
      d().kb.unshift(a);
      save();
      send(res, 201, a);
    }],
    ["PUT", /^\/api\/admin\/kb\/([\w-]+)$/, async (req, res, m) => {
      const a = find("kb", m[1]);
      if (!a) return send(res, 404, { error: "Not found" });
      const b = cleanArticle(await readBody(req).catch(() => ({})));
      if (!b.title || !b.body) return send(res, 400, { error: "Title and answer are required" });
      Object.assign(a, b, { updatedAt: now() });
      save();
      send(res, 200, a);
    }],
    ["DELETE", /^\/api\/admin\/kb\/([\w-]+)$/, (req, res, m) => {
      d().kb = d().kb.filter((a) => a.id !== m[1]);
      save();
      send(res, 200, { ok: true });
    }],

    // orders
    ["GET", /^\/api\/admin\/orders$/, (req, res) => send(res, 200, { orders: d().orders.map(presentOrder), statuses: STATUS_TEXT })],
    ["PUT", /^\/api\/admin\/orders\/(\d+)$/, async (req, res, m) => {
      const o = find("orders", m[1]);
      if (!o) return send(res, 404, { error: "Not found" });
      const b = await readBody(req).catch(() => ({}));
      if (b.status && STATUS_TEXT[b.status]) o.status = b.status;
      for (const k of ["eta", "lastScan", "carrier"]) if (typeof b[k] === "string" && b[k].trim()) o[k] = str(b[k], 120);
      save();
      send(res, 200, presentOrder(o));
    }],

    // settings
    ["GET", /^\/api\/admin\/settings$/, (req, res) => send(res, 200, d().settings)],
    ["PUT", /^\/api\/admin\/settings$/, async (req, res) => {
      const b = await readBody(req).catch(() => ({}));
      const s = d().settings;
      for (const k of ["assistantName", "companyName"]) if (str(b[k], 40)) s[k] = str(b[k], 40);
      for (const k of ["greeting", "fallbackMessage", "offlineMessage"]) if (str(b[k], 400)) s[k] = str(b[k], 400);
      if (typeof b.botEnabled === "boolean") s.botEnabled = b.botEnabled;
      const rate = Number(b.defaultVoiceRate);
      if (rate >= 0.8 && rate <= 1.3) s.defaultVoiceRate = rate;
      s.updatedAt = now();
      save();
      send(res, 200, s);
    }],

    // remove the seeded sample data
    ["POST", /^\/api\/admin\/clear-samples$/, (req, res) => {
      for (const k of ["conversations", "tickets", "callbacks"]) d()[k] = d()[k].filter((x) => !x.sample);
      save();
      send(res, 200, { ok: true });
    }],
  ];
}

function cleanArticle(b) {
  const keywords = (Array.isArray(b.keywords) ? b.keywords : String(b.keywords || "").split(","))
    .map((k) => String(k).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
  return { title: str(b.title, 120), body: str(b.body, 1200), keywords };
}

export { uid };
