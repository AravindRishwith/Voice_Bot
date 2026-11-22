// Tiny JSON-file database. Everything lives in data/db.json so admins' edits persist.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

let FILE;
let data;
let timer;

export const uid = (prefix = "") => prefix + crypto.randomBytes(6).toString("hex");
export const now = () => new Date().toISOString();

export function initDb(rootDir) {
  FILE = path.join(rootDir, "data", "db.json");
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  if (fs.existsSync(FILE)) {
    data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    // forward-compatible: add any collections missing from older files
    const fresh = seed();
    for (const k of Object.keys(fresh)) if (data[k] === undefined) data[k] = fresh[k];
    for (const [k, v] of Object.entries(fresh.settings)) if (data.settings[k] === undefined) data.settings[k] = v;
    delete data.settings.tone; // retired settings from an earlier version
    delete data.settings.extraInstructions;
    for (const c of data.conversations) delete c.brain;
    flush();
  } else {
    data = seed();
    flush();
  }
  return data;
}

export const db = () => data;

export function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 120);
}

function flush() {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

process.on("exit", () => {
  if (timer) flush();
});

// ---------------- seed ----------------
function daysAgo(d, h = 10, m = 0) {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(h, m, 0, 0);
  return t.toISOString();
}

function seed() {
  const orders = [
    { id: "48213", status: "out_for_delivery", items: ["Aura Wireless Headphones"], carrier: "UPS", eta: "today by 8 PM", lastScan: "Left the local depot at 7:42 AM", total: 149.0, placed: "Nov 18" },
    { id: "51907", status: "delayed", items: ["Halo Smart Lamp", "USB-C Cable (2m)"], carrier: "FedEx", eta: "Nov 26 (was Nov 23)", lastScan: "Weather hold at the Memphis hub", total: 84.5, placed: "Nov 15" },
    { id: "39420", status: "delivered", items: ["Pulse Fitness Band"], carrier: "USPS", eta: "Delivered Nov 12", lastScan: "Left at front door, Nov 12, 2:10 PM", total: 59.99, placed: "Nov 8" },
    { id: "60012", status: "processing", items: ["Nova Desk Speaker"], carrier: "Not assigned yet", eta: "Ships within 24 hours", lastScan: "Order confirmed, being packed", total: 199.0, placed: "Nov 21" },
    { id: "55120", status: "shipped", items: ["Echo Charging Dock"], carrier: "DHL", eta: "Nov 25", lastScan: "In transit, Louisville KY", total: 39.0, placed: "Nov 19" },
  ];

  const kb = [
    { id: "kb-reset", title: "Reset your password", keywords: ["password", "reset", "login", "log in", "sign in", "locked"], body: "Tap 'Forgot password' on the sign-in screen. We'll email a link that's valid for 30 minutes." },
    { id: "kb-returns", title: "Returns & refunds policy", keywords: ["return", "refund", "money back", "exchange"], body: "Return most items within 30 days of delivery. Refunds land on the original payment method in 3–5 business days." },
    { id: "kb-shipping", title: "Shipping times", keywords: ["shipping", "delivery", "how long", "arrive", "ship"], body: "Standard shipping takes 3–5 business days. Plus members get free 2-day shipping." },
    { id: "kb-plan", title: "Change or cancel your plan", keywords: ["plan", "cancel", "upgrade", "downgrade", "subscription", "membership"], body: "Manage your plan under Account → Membership. Changes apply at your next renewal date." },
    { id: "kb-2fa", title: "Turn on two-factor sign-in", keywords: ["2fa", "two factor", "security", "verification", "hacked"], body: "Go to Account → Security and turn on two-factor sign-in with an authenticator app or SMS." },
    { id: "kb-warranty", title: "Warranty coverage", keywords: ["warranty", "broken", "defect", "not working", "stopped working", "repair"], body: "All Lumen devices carry a 1-year limited warranty. Plus members get 2 years." },
  ].map((a) => ({ ...a, updatedAt: daysAgo(10) }));

  // Sample history so the dashboard isn't empty on day one (flagged sample: true).
  const samples = [
    { d: 6, h: 9, mood: "happy", rating: "up", tools: ["lookup_order"], u: "Where's my order 48213?", a: "Great news! It's out for delivery with UPS and should arrive today by 8 PM." },
    { d: 6, h: 14, mood: "empathetic", rating: "up", tools: ["lookup_order", "create_support_ticket"], esc: true, u: "My lamp order is late again, this is ridiculous.", a: "I'm really sorry. It's on a weather hold, so I've flagged it for a specialist who'll reply within 4 hours." },
    { d: 5, h: 11, mood: "calm", rating: null, tools: ["search_help_center"], u: "How do I reset my password?", a: "Tap 'Forgot password' on the sign-in screen and we'll email you a link that's good for 30 minutes." },
    { d: 5, h: 16, mood: "happy", rating: "up", tools: ["check_refund_eligibility"], u: "Can I return my fitness band?", a: "Yes! It qualifies for a full refund of $59.99 if you send it back by December 12." },
    { d: 4, h: 10, mood: "focused", rating: null, tools: ["get_account_overview"], u: "What plan am I on?", a: "You're on Lumen Plus at $12 a month, renewing December 3." },
    { d: 3, h: 13, mood: "apologetic", rating: "down", tools: ["lookup_order"], u: "Order 77777 please", a: "Hmm, I can't find that order. Could you double-check the number?" },
    { d: 3, h: 15, mood: "warm", rating: "up", tools: ["schedule_callback"], u: "Can someone call me tomorrow morning?", a: "Done. A specialist will call the number on file tomorrow morning." },
    { d: 2, h: 9, mood: "empathetic", rating: "up", tools: ["create_support_ticket"], esc: true, u: "I need to talk to a real person.", a: "Totally fair. I've opened a ticket and a specialist will get back to you within 24 hours." },
    { d: 1, h: 12, mood: "calm", rating: null, tools: ["search_help_center"], u: "Is my speaker under warranty?", a: "All Lumen devices have a 1-year warranty, and Plus members get 2 years." },
    { d: 1, h: 17, mood: "happy", rating: "up", tools: ["lookup_order"], u: "Has 60012 shipped?", a: "It's being packed right now and ships within 24 hours." },
    { d: 0, h: 9, mood: "warm", rating: null, tools: [], u: "Hi there!", a: "Hey! I'm Aria from Lumen. What can I help you with today?" },
  ];

  const conversations = samples.map((s, i) => {
    const start = daysAgo(s.d, s.h, 5 + i);
    return {
      id: `conv-sample-${i + 1}`,
      sample: true,
      startedAt: start,
      updatedAt: start,
      status: s.esc ? "escalated" : s.d > 0 ? "resolved" : "active",
      rating: s.rating,
      messages: [
        { role: "user", text: s.u, at: start },
        { role: "assistant", text: s.a, mood: s.mood, tools: s.tools, at: start },
      ],
    };
  });

  return {
    settings: {
      assistantName: "Aria",
      companyName: "Lumen",
      greeting: "I'm Aria from Lumen. What can I help you with today?",
      fallbackMessage: "Hmm, I'm not totally sure I caught that. I can track an order, check a refund, look at your account, or get you a human. Which sounds right?",
      botEnabled: true,
      offlineMessage: "Our assistant is taking a short break. Please leave a message and a specialist will get back to you soon.",
      defaultVoiceRate: 1,
      updatedAt: now(),
    },
    customer: { name: "Alex", plan: "Lumen Plus", price: "$12/month", renews: "December 3", memberSince: "2023", loyaltyPoints: 2480 },
    orders,
    kb,
    tickets: [
      { id: "LUM-7302", sample: true, summary: "Lamp order 51907 delayed twice, customer frustrated", category: "order", priority: "high", status: "open", conversationId: "conv-sample-2", createdAt: daysAgo(6, 14, 7), notes: [] },
      { id: "LUM-7309", sample: true, summary: "Customer asked for a human agent", category: "other", priority: "normal", status: "in_progress", conversationId: "conv-sample-8", createdAt: daysAgo(2, 9, 12), notes: [{ at: daysAgo(1, 10), text: "Emailed customer, awaiting reply." }] },
    ],
    callbacks: [
      { id: "cb-sample-1", sample: true, timeWindow: "tomorrow morning", topic: "Follow-up with Lumen Care", status: "scheduled", conversationId: "conv-sample-7", createdAt: daysAgo(3, 15, 11) },
    ],
    conversations,
  };
}
