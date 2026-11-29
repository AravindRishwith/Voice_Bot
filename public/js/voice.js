// Voice engine: speech-to-text (Web Speech API), mic level metering, and
// a sentence queue for expressive text-to-speech.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

const PROSODY = {
  warm:       { rate: 1.0,  pitch: 1.05 },
  happy:      { rate: 1.06, pitch: 1.12 },
  calm:       { rate: 0.97, pitch: 1.0 },
  empathetic: { rate: 0.93, pitch: 0.98 },
  focused:    { rate: 1.02, pitch: 1.0 },
  apologetic: { rate: 0.94, pitch: 0.96 },
};

export class VoiceEngine extends EventTarget {
  constructor() {
    super();
    this.canListen = Boolean(SR);
    this.canSpeak = "speechSynthesis" in window;
    this.lang = navigator.language || "en-US";
    this.listening = false;
    this.wantListening = false;
    this.finalBuf = "";
    this.interim = "";
    this.queue = [];
    this.speaking = false;
    this.rate = 1;
    this.pulse = 0;
    this.voice = null;
    this.voices = [];
    if (this.canSpeak) {
      this.loadVoices();
      speechSynthesis.addEventListener?.("voiceschanged", () => this.loadVoices());
    }
    // Keep the microphone lifecycle in sync with the tab/window so a
    // backgrounded tab never leaves a stuck recognition instance behind.
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this._autoStop();
        else this._autoResume();
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("blur", () => this._autoStop());
      window.addEventListener("focus", () => this._autoResume());
    }
  }

  // ---------- lifecycle helpers ----------

  clearTimers() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  /** Called when the tab/window loses focus or the page hides: stop cleanly. */
  _autoStop() {
    if (!this.listening && !this.wantListening) return;
    this.wantListening = false;
    this.stopListening();
    this.emit("listenend");
  }

  /** Called when the tab/window regains focus: start listening again if we were set up to. */
  _autoResume() {
    if (!this.wantListening) return;
    if (this.listening) return;
    this.startListening();
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  // ---------- voices ----------
  loadVoices() {
    const all = speechSynthesis.getVoices();
    if (!all.length) return;
    const score = (v) => {
      let s = 0;
      if (v.lang?.toLowerCase().startsWith(this.lang.slice(0, 2).toLowerCase())) s += 10;
      if (/en[-_]?(US|GB)/i.test(v.lang)) s += 2;
      if (/natural|neural/i.test(v.name)) s += 8;
      if (/premium/i.test(v.name)) s += 6;
      if (/enhanced/i.test(v.name)) s += 4;
      if (/google us english|ava|zoe|samantha|jenny|aria|sonia|libby/i.test(v.name)) s += 3;
      if (/compact|eloquence|bad news|bells|boing|bubbles|cellos|jester|organ|trinoids|whisper|zarvox|albert|bahh|wobble|superstar|grandma|grandpa|rocko|shelley|reed|sandy|flo|eddy/i.test(v.name)) s -= 20;
      return s;
    };
    this.voices = [...all].sort((a, b) => score(b) - score(a));
    const saved = safeGet("aria.voice");
    this.voice = this.voices.find((v) => v.name === saved) || this.voices[0];
    this.emit("voices", this.voices);
  }

  setVoice(name) {
    const v = this.voices.find((x) => x.name === name);
    if (v) {
      this.voice = v;
      safeSet("aria.voice", name);
    }
  }

  // ---------- microphone level ----------
  async initMic() {
    if (this.analyser) {
      if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      return true;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.6;
      src.connect(this.analyser);
      this.buf = new Uint8Array(this.analyser.fftSize);
      return true;
    } catch (err) {
      this.emit("error", { code: err.name === "NotAllowedError" ? "mic-denied" : "mic-failed", message: err.message });
      return false;
    }
  }

  micLevel() {
    if (!this.analyser) return 0;
    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.buf.length) * 4.5);
  }

  // Simulated "mouth" level while the synth talks (the synth's audio isn't exposed).
  speakLevel(t) {
    if (!this.speaking) return 0;
    this.pulse *= 0.9;
    return Math.min(1, 0.22 + this.pulse * 0.45 + Math.abs(Math.sin(t * 11)) * 0.12 + Math.abs(Math.sin(t * 4.3)) * 0.1);
  }

  // ---------- speech to text ----------
  startListening() {
    if (!this.canListen) return false;
    this.wantListening = true;
    this.finalBuf = "";
    this.interim = "";
    this._spawn();
    return true;
  }

  _spawn() {
    if (this.rec) return;
    const rec = new SR();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.listening = true;
      this.emit("listenstart");
    };
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.finalBuf += r[0].transcript + " ";
        else interim += r[0].transcript;
      }
      this.interim = interim;
      const live = (this.finalBuf + interim).replace(/\s+/g, " ").trim();
      this.emit("interim", live);
      clearTimeout(this.silenceTimer);
      // End of turn: a short pause after final words, longer if words are still "interim".
      this.silenceTimer = setTimeout(() => this.commit(), interim ? 1500 : 750);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      // Clean up the recognition instance on any error.
      this.rec = null;
      this.listening = false;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.wantListening = false;
        this.emit("error", { code: "mic-denied", message: "Microphone access was blocked." });
        this.emit("listenend");
      } else if (e.error === "network") {
        // Network failure — don't auto-restart; let the UI decide.
        this.wantListening = false;
        this.emit("error", { code: "network", message: "Speech recognition network error." });
        this.emit("listenend");
      } else {
        this.emit("error", { code: e.error, message: `Speech recognition error: ${e.error}` });
        this.emit("listenend");
      }
    };
    rec.onend = () => {
      // If onerror already cleaned up, rec may already be null.
      if (!this.rec) return;
      this.rec = null;
      this.listening = false;
      if (this.wantListening) {
        // Chrome ends sessions after silence; quietly restart while we still want to listen.
        setTimeout(() => this.wantListening && this._spawn(), 120);
      } else {
        this.emit("listenend");
      }
    };
    this.rec = rec;
    try {
      rec.start();
    } catch {
      this.rec = null;
    }
  }

  commit() {
    clearTimeout(this.silenceTimer);
    const text = (this.finalBuf + this.interim).replace(/\s+/g, " ").trim();
    this.finalBuf = "";
    this.interim = "";
    if (!text) return;
    this.stopListening();
    this.emit("utterance", text);
  }

  stopListening() {
    clearTimeout(this.silenceTimer);
    this.wantListening = false;
    if (this.rec) {
      try { this.rec.abort(); } catch { /* already stopped */ }
    }
  }

  /** Fully tear down the engine: abort any in-flight utterance queue, stop listening,
   * reset recognition state, and clear timers. Call when the user returns to the tab
   * or the page loses focus. (The visibilitychange/blur/focus listeners are kept;
   * they're bound once for the page lifetime.) */
  reset() {
    this.clearTimers();
    this.stopListening();
    this.rec = null;
    this.finalBuf = "";
    this.interim = "";
    this.queue = [];
    this.speaking = false;
    this.wantListening = false;
  }

  currentTranscript() {
    return (this.finalBuf + this.interim).replace(/\s+/g, " ").trim();
  }

  // ---------- text to speech ----------
  speak(text, mood = "warm") {
    if (!this.canSpeak) return;
    const clean = toSpeakable(text);
    if (!clean) return;
    this.queue.push({ text: clean, mood });
    if (!this.speaking) this._next();
  }

  _next() {
    const item = this.queue.shift();
    if (!item) {
      if (this.speaking) {
        this.speaking = false;
        this.emit("speakend");
      }
      return;
    }
    const p = PROSODY[item.mood] || PROSODY.warm;
    const u = new SpeechSynthesisUtterance(item.text);
    if (this.voice) u.voice = this.voice;
    u.lang = this.voice?.lang || this.lang;
    // a little natural variation sentence to sentence
    u.rate = Math.max(0.6, Math.min(1.6, this.rate * p.rate * (0.97 + Math.random() * 0.06)));
    u.pitch = p.pitch;
    u.onstart = () => {
      if (!this.speaking) {
        this.speaking = true;
        this.emit("speakstart");
      }
      this.emit("sentence", item.text);
      this.pulse = 1;
    };
    u.onboundary = () => { this.pulse = 1; };
    u.onend = u.onerror = () => {
      this.current = null;
      this._next();
    };
    this.current = u;
    this.speaking = true;
    speechSynthesis.speak(u);
  }

  cancelSpeech() {
    this.queue = [];
    const was = this.speaking;
    this.speaking = false;
    if (this.canSpeak) speechSynthesis.cancel();
    if (was) this.emit("speakend", { cancelled: true });
  }

  get busySpeaking() {
    return this.speaking || this.queue.length > 0;
  }
}

export function toSpeakable(t) {
  return String(t)
    .replace(/\[\[[a-z]+\]\]/gi, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }
