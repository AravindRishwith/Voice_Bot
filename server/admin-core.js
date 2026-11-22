// Admin helpers with no Node dependencies, shared by the server and the
// browser-only build (GitHub Pages).

import { db } from "./db.js";

// ---------------- helpers ----------------
export const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function summarize(c) {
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

export function stats() {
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

export function cleanArticle(b) {
  const keywords = (Array.isArray(b.keywords) ? b.keywords : String(b.keywords || "").split(","))
    .map((k) => String(k).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
  return { title: str(b.title, 120), body: str(b.body, 1200), keywords };
}
