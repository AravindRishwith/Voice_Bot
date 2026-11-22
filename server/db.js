// Tiny JSON-file database. Everything lives in data/db.json so admins' edits persist.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { seed } from "./seed.js";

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
