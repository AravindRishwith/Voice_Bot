// Browser storage for the GitHub Pages build. Same interface as server/db.js,
// but data lives in this browser's localStorage.

import { seed } from "./seed.js";

const KEY = "aria.db.v1";
let data = null;
let timer;

export const now = () => new Date().toISOString();
export const uid = (prefix = "") =>
  prefix + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

function load() {
  try {
    data = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    data = null;
  }
  const fresh = seed();
  if (!data) {
    data = fresh;
    persist();
    return;
  }
  for (const k of Object.keys(fresh)) if (data[k] === undefined) data[k] = fresh[k];
  for (const [k, v] of Object.entries(fresh.settings)) if (data.settings[k] === undefined) data.settings[k] = v;
}

export function db() {
  if (!data) load();
  return data;
}

export function save() {
  clearTimeout(timer);
  timer = setTimeout(persist, 80);
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
}

// Wipe this browser's copy and start again from the seed data.
export function resetAll() {
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
  data = null;
}
