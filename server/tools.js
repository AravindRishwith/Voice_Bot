// Support tools the assistant can call. Backed by the JSON db, so admin edits
// (orders, help articles) change what the assistant says immediately.

import { db, save, now, uid } from "./db.js";

export const STATUS_TEXT = {
  processing: "Being packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delayed: "Delayed in transit",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const STEP = { processing: 1, shipped: 2, delayed: 2, out_for_delivery: 3, delivered: 4, cancelled: 0 };

export const TOOL_DEFS = [
  {
    name: "lookup_order",
    description: "Look up the live status of a customer's order by its order number. Use whenever the customer asks where an order is, when it arrives, or anything about a specific order.",
    input_schema: { type: "object", properties: { order_id: { type: "string", description: "The order number, digits only, e.g. 48213" } }, required: ["order_id"], additionalProperties: false },
  },
  {
    name: "check_refund_eligibility",
    description: "Check whether an order can be returned or refunded and for how much.",
    input_schema: { type: "object", properties: { order_id: { type: "string", description: "The order number, digits only" } }, required: ["order_id"], additionalProperties: false },
  },
  {
    name: "get_account_overview",
    description: "Get the signed-in customer's account: name, membership plan, renewal date, loyalty points.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search_help_center",
    description: "Search the help center articles for how-to and policy questions (passwords, shipping, returns, plans, security, warranty, and anything else the team has written up).",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Short search query" } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "create_support_ticket",
    description: "Open a support ticket for a human specialist to follow up on. Use when the issue needs a person, or when the customer asks for one.",
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One-sentence summary of the issue" },
        category: { type: "string", enum: ["order", "billing", "technical", "account", "other"] },
        priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
      },
      required: ["summary", "category", "priority"],
      additionalProperties: false,
    },
  },
  {
    name: "schedule_callback",
    description: "Schedule a phone callback from a human specialist to the number already on file.",
    input_schema: {
      type: "object",
      properties: {
        time_window: { type: "string", description: "When the customer wants the call, e.g. 'tomorrow morning' or 'today 3-5 PM'" },
        topic: { type: "string", description: "What the call is about" },
      },
      required: ["time_window", "topic"],
      additionalProperties: false,
    },
  },
];

export const TOOL_LABELS = {
  lookup_order: "Looking up order",
  check_refund_eligibility: "Checking refund eligibility",
  get_account_overview: "Opening account",
  search_help_center: "Searching help center",
  create_support_ticket: "Creating support ticket",
  schedule_callback: "Scheduling callback",
};

// Short, spoken-style lines said while a tool runs.
export const TOOL_FILLERS = {
  lookup_order: ["Okay, pulling that order up now.", "One sec, let me find that order.", "Let me check where that's at."],
  check_refund_eligibility: ["Let me check what we can do there.", "Give me a second to check the return window."],
  get_account_overview: ["Let me open your account.", "One moment, grabbing your account."],
  search_help_center: ["Let me look that up for you.", "Hmm, let me find the right answer."],
  create_support_ticket: ["Okay, I'm writing that up for the team.", "Let me get a specialist on this."],
  schedule_callback: ["Sure, let me book that call.", "Okay, setting that up now."],
};

export const pickFiller = (name) => {
  const list = TOOL_FILLERS[name] || ["One moment."];
  return list[Math.floor(Math.random() * list.length)];
};

const digits = (v) => String(v ?? "").replace(/\D/g, "");
const str = (v, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function presentOrder(o) {
  return { order_id: o.id, ...o, statusText: STATUS_TEXT[o.status] || o.status, step: STEP[o.status] ?? 1 };
}

export function searchKb(query) {
  const q = str(query).toLowerCase();
  return db()
    .kb.map((a) => {
      let s = 0;
      for (const k of a.keywords || []) if (k && q.includes(k.toLowerCase())) s += 2;
      for (const w of a.title.toLowerCase().split(/\W+/)) if (w.length > 3 && q.includes(w)) s += 1;
      return { a, s };
    })
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .slice(0, 2)
    .map((x) => ({ id: x.a.id, title: x.a.title, summary: x.a.body }));
}

// Case-insensitive FAQ keyword match: returns the single best-matching article
// for a customer query, or null when nothing reasonably matches.
export function matchFAQ(queryText) {
  const q = str(queryText).toLowerCase();
  if (!q) return null;
  let best = null;
  let bestScore = 0;
  for (const a of db().kb) {
    let s = 0;
    for (const k of a.keywords || []) {
      const kw = String(k || "").toLowerCase().trim();
      if (kw && q.includes(kw)) s += 2;
    }
    for (const w of String(a.title || "").toLowerCase().split(/\W+/)) {
      if (w.length > 3 && q.includes(w)) s += 1;
    }
    if (s > bestScore) {
      bestScore = s;
      best = { id: a.id, title: a.title, summary: a.body };
    }
  }
  return bestScore > 0 ? best : null;
}

// ctx: { conversationId }
export function runTool(name, input = {}, ctx = {}) {
  const d = db();
  switch (name) {
    case "lookup_order": {
      const id = digits(input.order_id);
      if (!id) return { error: "No order number was given." };
      const o = d.orders.find((x) => x.id === id);
      if (!o) return { found: false, order_id: id, note: `No order ${id} on this account.` };
      return { found: true, ...presentOrder(o) };
    }
    case "check_refund_eligibility": {
      const id = digits(input.order_id);
      const o = d.orders.find((x) => x.id === id);
      if (!o) return { found: false, order_id: id };
      if (o.status === "delivered") return { found: true, order_id: id, eligible: true, amount: o.total, window: "Return within 30 days of delivery", method: "Free return label by email; refund in 3–5 business days" };
      if (o.status === "processing") return { found: true, order_id: id, eligible: true, amount: o.total, window: "Can be cancelled before it ships", method: "Instant cancellation, full refund" };
      if (o.status === "cancelled") return { found: true, order_id: id, eligible: false, reason: "This order was already cancelled and refunded.", amount: o.total };
      return { found: true, order_id: id, eligible: false, reason: "The order is still in transit. A return can start once it's delivered.", amount: o.total };
    }
    case "get_account_overview":
      return { ...d.customer, openTickets: d.tickets.filter((t) => t.status !== "resolved" && !t.sample).length };
    case "search_help_center": {
      const q = str(input.query);
      return { query: q, results: searchKb(q) };
    }
    case "create_support_ticket": {
      const summary = str(input.summary);
      if (!summary) return { error: "A ticket summary is required." };
      const priority = ["low", "normal", "high", "urgent"].includes(input.priority) ? input.priority : "normal";
      const category = ["order", "billing", "technical", "account", "other"].includes(input.category) ? input.category : "other";
      const nums = d.tickets.map((t) => Number(t.id.split("-")[1]) || 0);
      const id = `LUM-${Math.max(7310, ...nums) + 1 + Math.floor(Math.random() * 4)}`;
      const reply = { urgent: "within 1 hour", high: "within 4 hours", normal: "within 24 hours", low: "within 2 business days" }[priority];
      d.tickets.unshift({ id, summary, category, priority, status: "open", conversationId: ctx.conversationId || null, createdAt: now(), notes: [] });
      save();
      return { ticket_id: id, summary, category, priority, expected_reply: reply };
    }
    case "schedule_callback": {
      const when = str(input.time_window, 80);
      const topic = str(input.topic, 160);
      if (!when) return { error: "A time window is required." };
      d.callbacks.unshift({ id: uid("cb-"), timeWindow: when, topic, status: "scheduled", conversationId: ctx.conversationId || null, createdAt: now() });
      save();
      return { confirmed: true, time_window: when, topic, phone: "number on file ending in ••42", agent_team: `${d.settings.companyName} Care specialists` };
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}
