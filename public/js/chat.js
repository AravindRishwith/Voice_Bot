// Streams one assistant turn from the server's support engine.
// on: { session, mood, text, toolStart, toolResult }

export async function chat({ text, interrupted, sessionId, signal, on }) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, interrupted, sessionId }),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw Object.assign(new Error(err.error || `HTTP ${res.status}`), { code: "http" });
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, idx).split("\n").find((l) => l.startsWith("data: "));
      buf = buf.slice(idx + 2);
      if (!line) continue;
      const ev = JSON.parse(line.slice(6));
      switch (ev.type) {
        case "session": on.session?.(ev.sessionId); break;
        case "mood": on.mood?.(ev.mood); break;
        case "text": on.text?.(ev.text); break;
        case "tool_start": on.toolStart?.(ev); break;
        case "tool_result": on.toolResult?.(ev); break;
        case "error": throw Object.assign(new Error(ev.message), { code: ev.code });
        case "done": return;
        case "suggest": on.suggest?.(ev); break;
      }
    }
  }
}

export async function sendFeedback(sessionId, rating) {
  const r = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, rating }) });
  return r.ok;
}
