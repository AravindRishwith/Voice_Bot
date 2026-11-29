import { Orb, MOODS } from "./orb.js";
import { VoiceEngine } from "./voice.js";
import { chat, sendFeedback } from "./chat.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const el = {
  stateText: $("#stateText"),
  caption: $("#caption"),
  transcript: $("#transcript"),
  welcome: $("#welcomeNote"),
  input: $("#textInput"),
  composer: $("#composer"),
  mic: $("#micBtn"),
  orbBtn: $("#orbBtn"),
  mute: $("#muteBtn"),
  settingsBtn: $("#settingsBtn"),
  settings: $("#settings"),
  reset: $("#resetBtn"),
  voiceSelect: $("#voiceSelect"),
  rate: $("#rateInput"),
  rateOut: $("#rateOut"),
  handsFree: $("#handsFree"),
  bargeIn: $("#bargeIn"),
  moodChip: $("#moodChip"),
  badge: $("#brainBadge"),
  badgeText: $("#brainText"),
  toast: $("#toast"),
};

const voice = new VoiceEngine();
const orb = new Orb($("#orb"));

const S = {
  state: "idle",
  sessionId: null,
  active: false,          // a voice conversation is in progress
  greeted: false,
  voiceOn: load("aria.voiceOn", true),
  handsFree: load("aria.handsFree", true),
  bargeIn: load("aria.bargeIn", false),
  mood: "calm",
  abort: null,
  turn: null,             // { full, streamDone, spoke, bubble }
  pendingInterrupt: "",
  loudSince: 0,
  replies: 0,
  askedFeedback: false,
  config: {},
};

// ---------------- state + presentation ----------------
const STATE_TEXT = {
  idle: () => (S.active ? "Paused · tap to talk" : "Tap the orb to start"),
  listening: () => "Listening…",
  thinking: () => pick(["Thinking…", "On it…", "One sec…"]),
  speaking: () => "Speaking · tap to interrupt",
};

function setState(s) {
  if (S.state === s) return;
  S.state = s;
  document.body.dataset.state = s;
  orb.setState(s);
  el.stateText.textContent = STATE_TEXT[s]();
  el.mic.setAttribute("aria-pressed", String(s === "listening"));
  el.mic.setAttribute("aria-label", s === "listening" ? "Stop listening" : s === "idle" ? "Talk" : "Interrupt");
  if (s === "listening") showCaption("Go ahead, I'm listening…", true);
  if (s === "idle") showCaption(S.active ? "" : "Tap the orb or press Space, then just talk", true);
}

function setMood(m) {
  if (!MOODS[m]) return;
  S.mood = m;
  orb.setMood(m);
  const c = MOODS[m].a;
  el.moodChip.style.setProperty("--mood-color", `rgb(${c.join(",")})`);
  el.moodChip.lastChild.textContent = `sounding ${MOODS[m].label}`;
}

let showCaption = function (text, hint = false) {
  el.caption.textContent = text;
  el.caption.classList.toggle("hint", hint);
};

let toastTimer;
function toast(msg, ms = 4200) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.toast.hidden = true), ms);
}

function scrollDown() {
  el.transcript.scrollTop = el.transcript.scrollHeight;
}

function addBubble(role, text = "") {
  el.welcome?.remove();
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  if (text) div.textContent = text;
  el.transcript.appendChild(div);
  scrollDown();
  return div;
}

function typingDots(bubble) {
  const span = document.createElement("span");
  span.className = "typing";
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("i");
    span.appendChild(dot);
  }
  bubble.textContent = "";
  bubble.appendChild(span);
}

// ---------------- tool cards ----------------
function toolCard(ev) {
  const card = document.createElement("div");
  card.className = "tool";
  card.dataset.id = ev.id;
  card.innerHTML = `<div class="tool-head"><span class="spin"></span><span></span></div><div class="tool-body"></div>`;
  card.querySelector(".tool-head span:last-child").textContent = ev.label + "…";
  el.transcript.appendChild(card);
  scrollDown();
  return card;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const row = (k, v) => `<div class="tool-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
const money = (v) => `$${Number(v).toFixed(2)}`;

function fillToolCard(card, ev) {
  const r = ev.result || {};
  const head = card.querySelector(".tool-head span:last-child");
  const body = card.querySelector(".tool-body");
  const failed = r.error || r.found === false;
  card.classList.add(failed ? "fail" : "done");
  head.textContent = head.textContent.replace(/…$/, "");
  let html = "";

  switch (ev.name) {
    case "lookup_order": {
      if (!r.found) { html = `<div class="tool-title">Order #${esc(r.order_id)} <span class="pill bad">Not found</span></div>`; break; }
      const tone = { out_for_delivery: "ok", delivered: "ok", delayed: "warn", processing: "info" }[r.status] || "info";
      const bars = [1, 2, 3, 4].map((i) => `<i class="${i <= r.step ? "on" : ""}"></i>`).join("");
      html = `<div class="tool-title">Order #${esc(r.order_id)} <span class="pill ${tone}">${esc(r.statusText)}</span></div>
        <div class="track-bar">${bars}</div>
        <div class="track-labels"><span>Placed</span><span>Shipped</span><span>On the way</span><span>Delivered</span></div>
        ${row("Items", r.items.join(", "))}${row("Arriving", r.eta)}${row("Carrier", r.carrier)}${row("Latest", r.lastScan)}`;
      break;
    }
    case "check_refund_eligibility": {
      if (!r.found) { html = `<div class="tool-title">Order #${esc(r.order_id)} <span class="pill bad">Not found</span></div>`; break; }
      html = `<div class="tool-title">Refund · #${esc(r.order_id)} <span class="pill ${r.eligible ? "ok" : "warn"}">${r.eligible ? "Eligible" : "Not yet"}</span></div>
        ${row("Amount", money(r.amount))}${r.eligible ? row("Window", r.window) + row("How", r.method) : row("Why", r.reason)}`;
      break;
    }
    case "get_account_overview":
      html = `<div class="tool-title">${esc(r.name)}'s account <span class="pill info">${esc(r.plan)}</span></div>
        ${row("Price", r.price)}${row("Renews", r.renews)}${row("Points", Number(r.loyaltyPoints).toLocaleString())}${row("Member since", r.memberSince)}`;
      break;
    case "search_help_center":
      html = r.results?.length
        ? r.results.map((a) => `<div class="kb"><b>${esc(a.title)}</b><span>${esc(a.summary)}</span></div>`).join("")
        : `<div class="kb"><span>No matching articles for “${esc(r.query)}”.</span></div>`;
      break;
    case "create_support_ticket":
      if (r.error) { html = `<div class="kb"><span>${esc(r.error)}</span></div>`; break; }
      html = `<div class="tool-title">${esc(r.ticket_id)} <span class="pill ${r.priority === "urgent" || r.priority === "high" ? "warn" : "info"}">${esc(r.priority)}</span></div>
        ${row("Summary", r.summary)}${row("Team reply", r.expected_reply)}`;
      break;
    case "schedule_callback":
      if (r.error) { html = `<div class="kb"><span>${esc(r.error)}</span></div>`; break; }
      html = `<div class="tool-title">Callback booked <span class="pill ok">Confirmed</span></div>
        ${row("When", r.time_window)}${row("Calling", r.phone)}${row("About", r.topic)}`;
      break;
    default:
      html = `<div class="kb"><span>${esc(JSON.stringify(r))}</span></div>`;
  }
  body.innerHTML = html;
  scrollDown();
}

// ---------------- the conversation loop ----------------

// Break streamed text into speakable sentences.
function takeSentences(buf, final = false) {
  const out = [];
  const re = /^([\s\S]*?[.!?…]+["'”’)\]]?)(\s+)/;
  let m;
  while ((m = buf.match(re))) {
    // avoid splitting tiny fragments like "Mr." or "No."
    if (m[1].trim().length < 4 && buf.length > m[0].length) {
      const next = buf.slice(m[0].length).match(re);
      if (!next) break;
      out.push((m[0] + next[1]).trim());
      buf = buf.slice(m[0].length + next[0].length);
      continue;
    }
    out.push(m[1].trim());
    buf = buf.slice(m[0].length);
  }
  // long clause without punctuation yet: speak at a comma to keep latency low
  if (!final && buf.length > 140) {
    const cut = buf.lastIndexOf(", ", 120);
    if (cut > 40) {
      out.push(buf.slice(0, cut + 1).trim());
      buf = buf.slice(cut + 2);
    }
  }
  if (final && buf.trim()) {
    out.push(buf.trim());
    buf = "";
  }
  return { out, rest: buf };
}

function say(text) {
  if (!S.turn) return;
  S.turn.spoke = true;
  if (S.voiceOn && voice.canSpeak) voice.speak(text, S.mood);
}

async function handleUserText(text, { spoken = false } = {}) {
  text = text.trim();
  if (!text) return;
  let interrupted = S.pendingInterrupt;
  S.pendingInterrupt = "";
  if (S.state === "thinking" || S.state === "speaking") interrupted = interrupt() || interrupted;
  if (!spoken) voice.stopListening();

  addBubble("user", text);
  showCaption("");
  await runTurn(text, interrupted);
}

async function runTurn(text, interrupted) {
  const ctrl = new AbortController();
  S.abort = ctrl;
  setState("thinking");
  const bubble = addBubble("aria");
  typingDots(bubble);
  const turn = (S.turn = { full: "", streamDone: false, spoke: false, bubble, ctrl });
  let pending = "";
  let gotText = false;

  // Humans fill silence. If the answer takes a moment, say so.
  const filler = setTimeout(() => {
    if (!gotText && !turn.spoke && S.turn === turn) say(pick(["Mm, let me think.", "Okay, one sec.", "Hmm, good question.", "Let me see."]));
  }, 1700);

  // Text always streams into turn.bubble; tool cards slot in between bubbles.
  const on = {
    session: (id) => (S.sessionId = id),
    mood: (m) => setMood(m),
    text: (chunk) => {
      if (S.turn !== turn) return;
      gotText = true;
      const b = turn.bubble;
      if (!b.dataset.started) {
        b.dataset.started = "1";
        b.textContent = "";
        turn.base = turn.full;
      }
      turn.full += chunk;
      b.textContent = turn.full.slice(turn.base.length).trimStart();
      showCaption(lastWords(turn.full));
      scrollDown();
      pending += chunk;
      const { out, rest } = takeSentences(pending);
      pending = rest;
      out.forEach(say);
    },
    toolStart: (ev) => {
      if (S.turn !== turn) return;
      if (!turn.bubble.dataset.started) turn.bubble.remove();
      turn.cards = turn.cards || {};
      turn.cards[ev.id] = toolCard(ev);
      if (!turn.spoke) say(ev.filler || "One moment.");
    },
    toolResult: (ev) => {
      if (S.turn !== turn) return;
      const card = turn.cards?.[ev.id];
      if (card) fillToolCard(card, ev);
      // the rest of the reply continues in a fresh bubble under the card
      if (turn.bubble.isConnected && !turn.bubble.dataset.started) return;
      turn.bubble = addBubble("aria");
      typingDots(turn.bubble);
    },
    // One-tap escalation offered when no FAQ answer was found.
    suggest: (ev) => {
      if (S.turn !== turn) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = ev.label || "Escalate to Support Ticket";
      btn.style.alignSelf = "flex-start";
      btn.addEventListener("click", () => {
        btn.remove();
        handleUserText("I need to talk to a real person");
      });
      el.transcript.appendChild(btn);
      scrollDown();
    },
  };

  try {
    await chat({ text, interrupted, sessionId: S.sessionId, signal: ctrl.signal, on });
  } catch (err) {
    if (err.name === "AbortError" || ctrl.signal.aborted) return;
    console.warn("chat error", err);
    const msg = err instanceof TypeError ? "Hmm, I can't reach the server right now. Is it still running?" : "Sorry, I lost my train of thought there. Could you say that again?";
    turn.bubble.classList.add("error");
    turn.bubble.textContent = msg;
    turn.full = msg;
    setMood("apologetic");
    say(msg);
  } finally {
    clearTimeout(filler);
    if (S.turn === turn) {
      const { out } = takeSentences(pending, true);
      out.forEach(say);
      pending = "";
      turn.streamDone = true;
      if (turn.bubble.querySelector?.(".typing")) turn.bubble.remove();
      if (!turn.full.trim() && !turn.cards) bubble.remove();
      if (S.abort === ctrl) S.abort = null;
      S.replies++;
      maybeAskFeedback();
      if (!voice.busySpeaking) afterTurn();
    }
  }
}

// After a few replies, ask once how it's going (feeds the admin satisfaction score).
function maybeAskFeedback() {
  if (S.askedFeedback || S.replies < 3 || !S.sessionId) return;
  S.askedFeedback = true;
  const box = document.createElement("div");
  box.className = "feedback";
  box.innerHTML = `<span>How's ${esc(S.config.assistantName || "Aria")} doing?</span>
    <button type="button" data-r="up" aria-label="Helpful"><svg viewBox="0 0 24 24"><path d="M2 21h4V9H2v12Zm20-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.4-1.1L13.2 1 6.6 7.6C6.2 8 6 8.5 6 9v10a2 2 0 0 0 2 2h9c.8 0 1.5-.5 1.8-1.2l3-7.1.2-.7v-2Z"/></svg></button>
    <button type="button" data-r="down" aria-label="Not helpful"><svg viewBox="0 0 24 24"><path d="M22 3h-4v12h4V3ZM2 14a2 2 0 0 0 2 2h6.3l-1 4.6v.3c0 .4.2.8.4 1.1l1.1 1 6.6-6.6c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2H7c-.8 0-1.5.5-1.8 1.2l-3 7.1-.2.7v2Z"/></svg></button>`;
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const ok = await sendFeedback(S.sessionId, b.dataset.r).catch(() => false);
    box.innerHTML = ok ? `<span>Thanks, that really helps!</span>` : `<span>Couldn't save that, sorry.</span>`;
  });
  el.transcript.appendChild(box);
  scrollDown();
}

function lastWords(t, n = 22) {
  const w = t.trim().split(/\s+/);
  return (w.length > n ? "…" : "") + w.slice(-n).join(" ");
}

function afterTurn() {
  if (S.state === "listening") return;
  if (S.active && S.handsFree && voice.canListen) {
    setTimeout(() => {
      if (S.active && S.state !== "listening" && !voice.busySpeaking && (!S.turn || S.turn.streamDone)) listen();
    }, 280);
    setState("idle");
  } else {
    setState("idle");
  }
}

// Stop whatever Aria is doing. Returns what it was in the middle of saying.
function interrupt() {
  const t = S.turn;
  const wasSpeaking = voice.busySpeaking;
  const unfinished = t && (!t.streamDone || wasSpeaking);
  if (S.abort) S.abort.abort();
  S.abort = null;
  voice.cancelSpeech();
  S.turn = null;
  if (t && unfinished) {
    if (t.bubble?.querySelector?.(".typing")) t.bubble.remove();
    else t.bubble?.classList.add("interrupted");
    return t.full.trim();
  }
  return "";
}

function listen() {
  if (!voice.canListen) return;
  voice.startListening();
  setState("listening");
}

async function startConversation() {
  if (!voice.canListen) {
    toast("Voice input works in Chrome, Edge or Safari. You can still type, and Aria will talk back.", 6000);
    el.input.focus();
    S.active = false;
    return;
  }
  S.active = true;
  const micOk = await voice.initMic(); // also unlocks audio + permission prompt
  if (!micOk) {
    S.active = false;
    toast("I need microphone access to hear you. Allow it in the address bar, or just type.", 6000);
    el.input.focus();
    return;
  }
  if (!S.greeted) {
    S.greeted = true;
    const h = new Date().getHours();
    const hello = h < 5 ? "Hey, night owl!" : h < 12 ? "Good morning!" : h < 17 ? "Good afternoon!" : "Good evening!";
    const line = `${hello} ${S.config.greeting || "I'm Aria. What can I help you with today?"}`;
    setMood("happy");
    const bubble = addBubble("aria", line);
    S.turn = { full: line, streamDone: true, spoke: false, bubble };
    if (S.voiceOn && voice.canSpeak) {
      say(line);
      return; // listening starts when the greeting finishes (speakend)
    }
  }
  listen();
}

function stopAll() {
  interrupt();
  voice.stopListening();
  S.active = false;
  setState("idle");
}

// Orb, mic button and Space all share this.
function primaryAction() {
  switch (S.state) {
    case "idle":
      if (S.active) listen();
      else startConversation();
      break;
    case "listening":
      if (voice.currentTranscript()) voice.commit();
      else { voice.stopListening(); S.active = false; setState("idle"); }
      break;
    case "thinking":
    case "speaking":
      S.pendingInterrupt = interrupt();
      S.active = true;
      listen();
      break;
  }
}

// ---------------- voice events ----------------
voice.addEventListener("interim", (e) => {
  if (S.state === "listening") showCaption(e.detail || "…");
});
voice.addEventListener("utterance", (e) => handleUserText(e.detail, { spoken: true }));
voice.addEventListener("speakstart", () => {
  if (S.state !== "listening") setState("speaking");
});
voice.addEventListener("sentence", (e) => {
  if (S.state === "speaking") showCaption(e.detail);
});
voice.addEventListener("speakend", (e) => {
  if (e.detail?.cancelled) return;
  if (S.turn && !S.turn.streamDone) setState("thinking");
  else afterTurn();
});
voice.addEventListener("error", (e) => {
  const { code, message } = e.detail;
  if (code === "mic-denied") {
    S.active = false;
    setState("idle");
    toast("Microphone access blocked. Please type your query.", 6000);
  } else if (code === "network") {
    toast("Speech recognition needs an internet connection in this browser.");
  } else if (code !== "mic-failed") {
    console.warn(message);
  }
});
voice.addEventListener("listenend", () => {
  if (S.state === "listening") setState("idle");
});
voice.addEventListener("voices", () => fillVoices());

// ---------------- animation: orb level + voice barge-in ----------------
function frame(now) {
  const t = now / 1000;
  let lvl = 0;
  if (S.state === "listening") lvl = voice.micLevel();
  else if (S.state === "speaking") {
    lvl = voice.speakLevel(t);
    if (S.bargeIn && voice.analyser) {
      const mic = voice.micLevel();
      if (mic > 0.3) {
        S.loudSince ||= now;
        if (now - S.loudSince > 280) {
          S.loudSince = 0;
          S.pendingInterrupt = interrupt();
          listen();
        }
      } else S.loudSince = 0;
    }
  }
  orb.setLevel(lvl);
  el.mic.style.setProperty("--lvl", S.state === "listening" ? lvl.toFixed(3) : 0);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------- controls ----------------
el.orbBtn.addEventListener("click", primaryAction);
el.mic.addEventListener("click", primaryAction);

el.composer.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = el.input.value;
  el.input.value = "";
  handleUserText(text);
});

$$(".chip").forEach((c) => c.addEventListener("click", () => handleUserText(c.textContent)));

$$(".try").forEach((b) =>
  b.addEventListener("click", () => {
    $("#demo").scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => handleUserText(b.dataset.say), 450);
  })
);

$$("[data-talk]").forEach((b) =>
  b.addEventListener("click", () => {
    $("#demo").scrollIntoView({ behavior: "smooth", block: "center" });
    if (S.state === "idle") setTimeout(primaryAction, 350);
  })
);

document.addEventListener("keydown", (e) => {
  const tag = e.target.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target.isContentEditable;
  if (e.key === "Escape") {
    stopAll();
    return;
  }
  if (e.code === "Space" && !typing && tag !== "BUTTON" && tag !== "SUMMARY" && tag !== "A" && !e.repeat) {
    e.preventDefault();
    primaryAction();
  }
});

el.mute.setAttribute("aria-pressed", String(S.voiceOn));
el.mute.addEventListener("click", () => {
  S.voiceOn = !S.voiceOn;
  save("aria.voiceOn", S.voiceOn);
  el.mute.setAttribute("aria-pressed", String(S.voiceOn));
  if (!S.voiceOn) {
    voice.cancelSpeech();
    if (S.state === "speaking") afterTurn();
  }
  toast(S.voiceOn ? "Voice replies on" : "Voice replies off · Aria will reply in text", 2200);
});

el.settingsBtn.addEventListener("click", () => {
  const open = el.settings.hidden;
  el.settings.hidden = !open;
  el.settingsBtn.setAttribute("aria-expanded", String(open));
});

el.handsFree.checked = S.handsFree;
el.handsFree.addEventListener("change", () => save("aria.handsFree", (S.handsFree = el.handsFree.checked)));
el.bargeIn.checked = S.bargeIn;
el.bargeIn.addEventListener("change", async () => {
  save("aria.bargeIn", (S.bargeIn = el.bargeIn.checked));
  if (S.bargeIn) await voice.initMic();
});

const savedRate = Number(load("aria.rate", 1)) || 1;
voice.rate = savedRate;
el.rate.value = savedRate;
el.rateOut.textContent = savedRate.toFixed(2).replace(/0$/, "") + "×";
el.rate.addEventListener("input", () => {
  voice.rate = Number(el.rate.value);
  el.rateOut.textContent = voice.rate.toFixed(2).replace(/0$/, "") + "×";
  save("aria.rate", voice.rate);
});

function fillVoices() {
  const list = voice.voices.filter((v) => /^en/i.test(v.lang) || v.lang?.startsWith(voice.lang.slice(0, 2))).slice(0, 40);
  el.voiceSelect.innerHTML = "";
  for (const v of list.length ? list : voice.voices.slice(0, 40)) {
    const o = document.createElement("option");
    o.value = v.name;
    o.textContent = `${v.name} (${v.lang})`;
    if (v === voice.voice) o.selected = true;
    el.voiceSelect.appendChild(o);
  }
}
fillVoices();
el.voiceSelect.addEventListener("change", () => {
  voice.setVoice(el.voiceSelect.value);
  voice.cancelSpeech();
  voice.speak("Hi, this is how I sound now.", "warm");
});

el.reset.addEventListener("click", async () => {
  stopAll();
  const old = S.sessionId;
  S.sessionId = null;
  S.greeted = false;
  S.replies = 0;
  S.askedFeedback = false;
  setMood("calm");
  el.transcript.innerHTML = '<div class="note"><b>Fresh start.</b> Tap the orb and say hello.</div>';
  if (old) fetch("/api/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: old }) }).catch(() => {});
});

// ---------------- status ----------------
function setStatus(online, label) {
  el.badge.classList.toggle("live", online);
  el.badge.classList.toggle("demo", !online);
  el.badgeText.textContent = label || (online ? "Online" : "Offline");
}

el.badge.addEventListener("click", () => {
  toast(
    S.config.botEnabled === false
      ? "Aria is taking a break right now. Leave a message and a specialist will follow up."
      : `${S.config.assistantName || "Aria"} is online. Tap the orb or press Space and just talk.`,
    5000
  );
});

(async function loadConfig() {
  try {
    const r = await fetch("/api/config", { cache: "no-store" });
    S.config = await r.json();
    setStatus(S.config.botEnabled !== false);
    const name = S.config.assistantName || "Aria";
    $$("[data-name]").forEach((n) => (n.textContent = name));
    if (load("aria.rate", null) === null && S.config.defaultVoiceRate) {
      voice.rate = S.config.defaultVoiceRate;
      el.rate.value = voice.rate;
      el.rateOut.textContent = voice.rate.toFixed(2).replace(/0$/, "") + "×";
    }
  } catch {
    setStatus(false, "Server offline");
  }
})();

// ---------------- website flourishes ----------------
const io = new IntersectionObserver(
  (entries) => entries.forEach((en) => {
    if (en.isIntersecting) {
      en.target.classList.add("in");
      io.unobserve(en.target);
    }
  }),
  { threshold: 0.12 }
);
$$(".reveal").forEach((n, i) => {
  n.style.transitionDelay = `${(i % 3) * 70}ms`;
  io.observe(n);
});

const counterIO = new IntersectionObserver((entries) => {
  entries.forEach((en) => {
    if (!en.isIntersecting) return;
    counterIO.unobserve(en.target);
    $$("[data-count]", en.target).forEach((b) => {
      const end = Number(b.dataset.count);
      const suffix = b.dataset.suffix || "";
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / 1200);
        b.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))) + suffix;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
}, { threshold: 0.4 });
$$(".stats").forEach((s) => counterIO.observe(s));

window.addEventListener("pointermove", (e) => {
  document.documentElement.style.setProperty("--mx", e.clientX + "px");
  document.documentElement.style.setProperty("--my", e.clientY + "px");
}, { passive: true });

$$(".feature").forEach((f) =>
  f.addEventListener("pointermove", (e) => {
    const r = f.getBoundingClientRect();
    f.style.setProperty("--fx", e.clientX - r.left + "px");
    f.style.setProperty("--fy", e.clientY - r.top + "px");
  })
);

// ---------------- helpers ----------------
function load(k, d) {
  try {
    const v = localStorage.getItem(k);
    if (v !== null) return JSON.parse(v);
  } catch {
    /* localStorage blocked — try sessionStorage */
  }
  try {
    const v = sessionStorage.getItem(k);
    if (v !== null) return JSON.parse(v);
  } catch {
    /* sessionStorage blocked */
  }
  return d;
}
function save(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* localStorage full or blocked — fall back to sessionStorage */
    try {
      sessionStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* both blocked */
    }
  }
}

if (matchMedia("(pointer: coarse)").matches) {
  el.input.placeholder = "Type a message, or tap the mic…";
  const hint = "Tap the orb, then just talk";
  const orig = showCaption;
  showCaption = (text, isHint) => orig(isHint && /press Space/.test(text) ? hint : text, isHint);
}

setState("idle");
document.body.dataset.state = "idle";
el.stateText.textContent = STATE_TEXT.idle();
showCaption("Tap the orb or press Space, then just talk", true);
setMood("calm");
