// Builds the static GitHub Pages version into dist-pages/.
// The engine, tools and seed run in the browser; data is saved in localStorage.
//   node scripts/build-pages.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dist-pages");
const p = (...a) => path.join(ROOT, ...a);

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(p("public"), OUT, {
  recursive: true,
  filter: (src) => !src.endsWith(path.join("js", "brains.js")) && !src.endsWith(".DS_Store"),
});

// engine modules: shared server code + the browser storage layer named db.js
const engine = path.join(OUT, "engine");
fs.mkdirSync(engine);
for (const f of ["seed.js", "tools.js", "brains.js", "admin-core.js"]) fs.copyFileSync(p("server", f), path.join(engine, f));
fs.copyFileSync(p("pages", "db.js"), path.join(engine, "db.js"));
fs.copyFileSync(p("pages", "local-api.js"), path.join(OUT, "js", "local-api.js"));

// load the local API before the page scripts so their fetch() calls are answered in the browser
const inject = (file, apiSrc, beforeTag) => {
  const f = path.join(OUT, file);
  const html = fs.readFileSync(f, "utf8");
  if (!html.includes(beforeTag)) throw new Error(`${file}: couldn't find ${beforeTag}`);
  fs.writeFileSync(f, html.replace(beforeTag, `<script type="module" src="${apiSrc}"></script>\n  ${beforeTag}`));
};
inject("index.html", "js/local-api.js", '<script type="module" src="js/app.js"></script>');
inject(path.join("admin", "index.html"), "../js/local-api.js", '<script type="module" src="admin.js"></script>');

fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
fs.writeFileSync(path.join(OUT, "404.html"), '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=./"><title>Aria</title>');

const count = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
console.log(`Built dist-pages/ (${count(OUT)} files). Serve it with any static server to test.`);
