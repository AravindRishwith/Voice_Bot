// Living orb: a layered, breathing blob that reacts to voice level, state and mood.

// Green & gold family, tuned for a light background.
export const MOODS = {
  warm:       { a: [214, 168, 72],  b: [196, 122, 78],  label: "warm" },
  happy:      { a: [222, 186, 82],  b: [86, 158, 108],  label: "upbeat" },
  calm:       { a: [104, 156, 132], b: [44, 106, 80],   label: "calm" },
  empathetic: { a: [196, 138, 150], b: [150, 112, 148], label: "caring" },
  focused:    { a: [44, 106, 80],   b: [31, 77, 58],    label: "focused" },
  apologetic: { a: [200, 142, 132], b: [195, 154, 58],  label: "sorry" },
  listening:  { a: [56, 140, 100],  b: [195, 154, 58],  label: "listening" },
};

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => c1.map((v, i) => lerp(v, c2[i], t));
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export class Orb {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.state = "idle"; // idle | listening | thinking | speaking
    this.level = 0;      // smoothed 0..1
    this.target = 0;
    this.colA = [...MOODS.calm.a];
    this.colB = [...MOODS.calm.b];
    this.mood = "calm";
    this.t = 0;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.resize = this.resize.bind(this);
    new ResizeObserver(this.resize).observe(canvas);
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, r.width * dpr);
    this.canvas.height = Math.max(1, r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setState(s) { this.state = s; }
  setLevel(v) { this.target = Math.max(0, Math.min(1, v)); }
  setMood(m) { if (MOODS[m]) this.mood = m; }

  loop(now) {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.t += dt * (this.reduced ? 0.3 : 1);

    // ease level and colours
    const k = this.target > this.level ? 0.35 : 0.08;
    this.level = lerp(this.level, this.target, k);
    const want = this.state === "listening" ? MOODS.listening : MOODS[this.mood] || MOODS.calm;
    this.colA = mix(this.colA, want.a, 0.04);
    this.colB = mix(this.colB, want.b, 0.04);

    this.draw();
    requestAnimationFrame(this.loop);
  }

  draw() {
    const { ctx, w, h, t, level, state } = this;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const breathe = Math.sin(t * 1.3) * 0.02;
    const base = Math.min(w, h) * 0.27 * (1 + breathe + level * 0.22);

    // outer glow
    const glow = ctx.createRadialGradient(cx, cy, base * 0.4, cx, cy, base * 2.1);
    glow.addColorStop(0, rgba(this.colA, 0.22 + level * 0.18));
    glow.addColorStop(0.5, rgba(this.colB, 0.07 + level * 0.07));
    glow.addColorStop(1, rgba(this.colB, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // wobble amount by state
    const energy =
      state === "speaking" ? 0.05 + level * 0.16 :
      state === "listening" ? 0.035 + level * 0.2 :
      state === "thinking" ? 0.06 : 0.025;
    const speed = state === "thinking" ? 2.4 : state === "speaking" ? 1.8 : 1;

    for (let layer = 0; layer < 3; layer++) {
      const phase = layer * 2.1;
      const r = base * (1 - layer * 0.08);
      const c1 = layer === 1 ? this.colB : this.colA;
      const c2 = layer === 1 ? this.colA : this.colB;
      const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      g.addColorStop(0, rgba(c1, 0.5));
      g.addColorStop(1, rgba(c2, 0.62));
      ctx.fillStyle = g;
      ctx.beginPath();
      const N = 96;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        const n =
          Math.sin(a * 3 + t * speed * 1.1 + phase) * 0.5 +
          Math.sin(a * 5 - t * speed * 1.7 + phase * 1.3) * 0.3 +
          Math.sin(a * 2 + t * speed * 0.6 - phase) * 0.6;
        const rr = r * (1 + n * energy);
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // glassy core highlight
    const hl = ctx.createRadialGradient(cx - base * 0.35, cy - base * 0.4, 0, cx - base * 0.2, cy - base * 0.2, base * 1.1);
    hl.addColorStop(0, "rgba(255,255,255,0.55)");
    hl.addColorStop(0.25, "rgba(255,255,255,0.12)");
    hl.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hl;
    ctx.beginPath();
    ctx.arc(cx, cy, base * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // thinking: orbiting sparks
    if (state === "thinking") {
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + (i * Math.PI * 2) / 3;
        const rr = base * 1.28;
        ctx.fillStyle = rgba(i % 2 ? this.colA : this.colB, 0.9);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // listening: sound rings
    if (state === "listening") {
      for (let i = 0; i < 2; i++) {
        const p = (t * 0.6 + i * 0.5) % 1;
        ctx.strokeStyle = rgba(this.colA, (1 - p) * (0.25 + level * 0.5));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, base * (1.1 + p * 0.7), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}
