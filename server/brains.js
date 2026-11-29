// Aria's conversation engine: understands what the customer wants, runs the
// support tools, and streams a spoken-style reply. Runs locally, no API key.
// Events sent: {type:"mood"} {type:"text"} {type:"tool_start"} {type:"tool_result"}

import { db } from "./db.js";
import { TOOL_LABELS, runTool, pickFiller, matchFAQ } from "./tools.js";

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const STOP_NAMES = /^(looking|trying|calling|having|not|so|just|really|sorry|here|good|fine|okay|ok|still|done|annoyed|upset|angry|back|new|wondering)$/i;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

const money = (v) => `$${Number(v).toFixed(2).replace(/\.00$/, "")}`;
const say = (n) => (n ? `, ${n}` : "");
const spellTicket = (id) => id.replace("LUM-", "L U M ");
const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export async function respond({ session, conv, text, interrupted, send, signal }) {
  const mem = (session.memory ||= { name: null, lastOrder: null, turns: 0, frustrated: false });
  const { settings, orders } = db();
  mem.turns++;
  const q = text.toLowerCase();
  const orderId = (q.match(/\b(\d{5})\b/) || [])[1] || (/\b(it|that|this) order\b|\bmy order\b/.test(q) ? mem.lastOrder : null);
  const nameMatch = text.match(/\b(?:[Ii]'m|[Ii] am|[Mm]y name is|[Cc]all me)\s+([A-Z][a-z]+)\b/);
  const angry = /(angry|furious|ridiculous|terrible|worst|annoyed|frustrated|upset|unacceptable|hate|still not|again\b)/.test(q);
  if (angry) mem.frustrated = true;
  if (nameMatch && !STOP_NAMES.test(nameMatch[1])) mem.name = nameMatch[1];

  const tool = async (name, input) => {
    const id = "demo_" + Math.random().toString(36).slice(2, 9);
    send({ type: "tool_start", id, name, label: TOOL_LABELS[name], filler: pickFiller(name) });
    await sleep(650 + Math.random() * 550, signal);
    const result = runTool(name, input, { conversationId: conv.id });
    send({ type: "tool_result", id, name, input, result });
    return result;
  };

  await sleep(300 + Math.random() * 300, signal);
  let mood = "warm";
  let reply;

  if (interrupted && /^(wait|stop|hold on|sorry|no)\b/.test(q)) {
    mood = "calm";
    reply = pick(["Oh, sure, go ahead.", "Yep, I'm listening.", "No worries, what's up?"]);
  } else if (nameMatch && !orderId && !angry && !STOP_NAMES.test(nameMatch[1]) && q.split(/\s+/).length < 9) {
    mood = "happy";
    reply = pick([`Nice to meet you, ${mem.name}! What can I help you with today?`, `Hey ${mem.name}, lovely to meet you. What's going on?`]);
  } else if (/\b(are you (a )?(human|real|robot|bot|ai))\b/.test(q)) {
    reply = "I'm an AI assistant, but a pretty friendly one, I promise. I can track orders, sort out returns, or get a human on the line if you'd like.";
  } else if (/\b(human|real person|agent|representative|someone real)\b/.test(q)) {
    mood = "empathetic";
    const r = await tool("create_support_ticket", { summary: `Customer asked for a human: "${text.slice(0, 120)}"`, category: "other", priority: mem.frustrated ? "high" : "normal" });
    reply = `Totally fair. I've opened ticket ${spellTicket(r.ticket_id)} and a specialist will get back to you ${r.expected_reply}. Want me to book a callback too?`;
  } else if (/\b(call me back|callback|call back|phone me|give me a call|call me)\b/.test(q)) {
    mood = "focused";
    const when = (q.match(/\b(tomorrow morning|tomorrow afternoon|tomorrow|this afternoon|this evening|tonight|today|in an hour)\b/) || [])[1] || "the next available slot";
    const r = await tool("schedule_callback", { time_window: when, topic: `Follow-up with ${settings.companyName} Care` });
    reply = `Done! A specialist will call the ${r.phone} ${when === "the next available slot" ? "at the next available slot" : when}. Anything else in the meantime?`;
  } else if (/\b(refund|return|money back|send it back)\b/.test(q)) {
    if (!orderId) {
      reply = "I can help with that. What's the order number? It's five digits.";
    } else {
      mem.lastOrder = orderId;
      const r = await tool("check_refund_eligibility", { order_id: orderId });
      if (!r.found) { mood = "apologetic"; reply = `Hmm, I can't find order ${orderId} on your account. Could you double-check the number?`; }
      else if (r.eligible) { mood = "happy"; reply = `Good news${say(mem.name)}: that one qualifies for a full refund of ${money(r.amount)}. ${r.window}. Want me to start it?`; }
      else { mood = "empathetic"; reply = `${r.reason} As soon as it lands, you'll have thirty days to send it back, no questions asked.`; }
    }
  } else if (orderId || /\b(order|package|parcel|delivery|tracking|where'?s my|shipment)\b/.test(q)) {
    if (!orderId) {
      mood = mem.frustrated ? "empathetic" : "warm";
      reply = mem.frustrated ? "I'm really sorry, let's sort this out right now. What's your order number?" : pick(["Happy to check! What's the order number?", "Sure thing. Do you have the order number handy?"]);
    } else {
      mem.lastOrder = orderId;
      const o = await tool("lookup_order", { order_id: orderId });
      const hi = mem.turns === 1 && mem.name ? `Hi ${mem.name}! ` : "";
      if (!o.found) { mood = "apologetic"; reply = `${hi}Hmm, I'm not seeing order ${orderId}. Try one of these: ${orders.slice(0, 4).map((x) => x.id).join(", ")}.`; }
      else if (o.status === "out_for_delivery") { mood = "happy"; reply = `${hi}Great news! Your ${o.items[0]} order is out for delivery with ${o.carrier}, and it should arrive ${o.eta}.`; }
      else if (o.status === "delayed") { mood = "empathetic"; reply = `${hi}Ugh, I'm really sorry. It's held up: ${lowerFirst(o.lastScan)}. The new estimate is ${o.eta}. Want me to flag it for a specialist?`; }
      else if (o.status === "delivered") { mood = "calm"; reply = `${hi}It shows as delivered: ${lowerFirst(o.lastScan)}. If you can't find it, I can open a case for you.`; }
      else if (o.status === "shipped") { mood = "happy"; reply = `${hi}It's on its way with ${o.carrier}, last seen ${lowerFirst(o.lastScan)}, and it should arrive ${o.eta}.`; }
      else if (o.status === "cancelled") { mood = "calm"; reply = `${hi}That order was cancelled, and the refund went back to your original payment method.`; }
      else { mood = "focused"; reply = `${hi}It's being packed right now and ${lowerFirst(o.eta)}. You'll get tracking by email as soon as it's moving.`; }
    }
  } else if (/\b(account|plan|membership|subscription|points|renew)\b/.test(q)) {
    mood = "focused";
    const a = await tool("get_account_overview", {});
    reply = `You're on ${a.plan} at ${a.price}, renewing ${a.renews}, and you've got ${a.loyaltyPoints.toLocaleString()} points saved up. Nice!`;
  } else if (/\b(password|log ?in|sign ?in|locked|2fa|two factor|hacked|shipping|warranty|broken|not working|policy|how do i|how can i)\b/.test(q)) {
    mood = "calm";
    const r = await tool("search_help_center", { query: q });
    reply = r.results[0] ? `${r.results[0].summary} Want me to walk you through it?` : "I couldn't find an article for that. Want me to open a ticket so a specialist can help?";
  } else if (/\b(thank|thanks|cheers|appreciate)\b/.test(q)) {
    mood = "happy";
    reply = pick([`Anytime${say(mem.name)}! Anything else I can do?`, "You're so welcome. Happy to help!", "My pleasure! Holler if you need anything else."]);
  } else if (/\b(bye|goodbye|that'?s all|see you|nothing else)\b/.test(q)) {
    reply = pick([`Take care${say(mem.name)}! Have a great day.`, "Bye for now, it was great chatting!"]);
  } else if (/^(hi|hey|hello|yo|good (morning|afternoon|evening))\b/.test(q)) {
    mood = "happy";
    reply = mem.turns > 1 ? "Hey again! What can I do for you?" : `Hey there! ${settings.greeting}`;
  } else if (angry) {
    mood = "empathetic";
    reply = "I hear you, and I'm sorry it's been such a hassle. Tell me what happened and I'll do my best to fix it.";
  } else if (/\b(how are you|how's it going|how are things)\b/.test(q)) {
    mood = "happy";
    reply = "I'm doing great, thanks for asking! How about you, and what can I help with?";
  } else if (/\b(yes|yeah|yep|sure|please do|go ahead)\b/.test(q) && mem.lastOrder) {
    mood = "focused";
    const r = await tool("create_support_ticket", { summary: `Follow-up on order ${mem.lastOrder}`, category: "order", priority: mem.frustrated ? "high" : "normal" });
    reply = `All set. Ticket ${spellTicket(r.ticket_id)} is open and someone will follow up ${r.expected_reply}.`;
  } else {
    // No specific intent matched — try the FAQ knowledge base (case-insensitive).
    const faq = matchFAQ(text);
    if (faq) {
      mood = "calm";
      reply = `${faq.summary} Want me to walk you through it?`;
    } else {
      mem.misses = (mem.misses || 0) + 1;
      reply = mem.misses === 1 && settings.fallbackMessage
        ? settings.fallbackMessage
        : pick([
            "Sorry, could you say that a different way? I'm best with orders, returns, account stuff and login help.",
            "Hmm, I didn't quite get that. Try something like \"where's my order\" or \"I need a refund\", or I can get you a person.",
          ]);
      // Offer a one-tap escalation to a human specialist.
      send({ type: "suggest", action: "escalate", label: "Escalate to Support Ticket" });
    }
  }

  send({ type: "mood", mood });
  for (const word of reply.match(/\S+\s*/g) || []) {
    await sleep(26 + Math.random() * 38, signal);
    send({ type: "text", text: word });
  }
}
