// Aria admin dashboard (vanilla JS, hash router).

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $("#view");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const MOODS = { warm: "Warm", happy: "Upbeat", calm: "Calm", empathetic: "Caring", focused: "Focused", apologetic: "Apologetic" };
const TOOLS = {
  lookup_order: "Order lookup",
  check_refund_eligibility: "Refund check",
  get_account_overview: "Account",
  search_help_center: "Help center",
  create_support_ticket: "Ticket",
  schedule_callback: "Callback",
};
const STATUS_PILL = { active: "blue", resolved: "green", escalated: "gold", open: "gold", in_progress: "blue", scheduled: "blue", done: "green", missed: "rose" };
const PRIORITY_PILL = { low: "", normal: "blue", high: "gold", urgent: "rose" };
const label = (s) => String(s || "").replace(/_/g, " ");

// ---------------- api ----------------
async function api(method, path, body) {
  const r = await fetch("/api/admin" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  if (r.status === 401 && path !== "/login") {
    showLogin();
    throw new Error("Signed out");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

// ---------------- formatting ----------------
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
const dt = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const pill = (text, tone = "") => `<span class="pill ${tone}">${esc(label(text))}</span>`;
const ratingPill = (r) =>
  r === "up" ? `<span class="pill green" title="Customer rated helpful">${thumb()} Helpful</span>`
  : r === "down" ? `<span class="pill rose" title="Customer rated not helpful">${thumb(true)} Not helpful</span>`
  : `<span class="tchip">No rating</span>`;
function thumb(down) {
  return down
    ? `<svg viewBox="0 0 24 24"><path d="M22 3h-4v12h4V3ZM2 14a2 2 0 0 0 2 2h6.3l-1 4.6v.3c0 .4.2.8.4 1.1l1.1 1 6.6-6.6c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2H7c-.8 0-1.5.5-1.8 1.2l-3 7.1-.2.7v2Z"/></svg>`
    : `<svg viewBox="0 0 24 24"><path d="M2 21h4V9H2v12Zm20-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.4-1.1L13.2 1 6.6 7.6C6.2 8 6 8.5 6 9v10a2 2 0 0 0 2 2h9c.8 0 1.5-.5 1.8-1.2l3-7.1.2-.7v-2Z"/></svg>`;
}

let toastTimer;
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("err", err);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

// ---------------- auth ----------------
function showLogin() {
  $("#app").hidden = true;
  $("#login").hidden = false;
  closeDrawer(true);
  setTimeout(() => $("#password").focus(), 50);
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter || $("#loginForm button");
  btn.disabled = true;
  $("#loginError").textContent = "";
  try {
    await api("POST", "/login", { password: $("#password").value });
    $("#password").value = "";
    await boot();
  } catch (err) {
    $("#loginError").textContent = err.message === "Wrong password" ? "That password didn't work. Try again." : err.message;
  } finally {
    btn.disabled = false;
  }
});

$("#logoutBtn").addEventListener("click", async () => {
  await api("POST", "/logout").catch(() => {});
  showLogin();
});

// ---------------- forgot / reset password ----------------
const resetForm = $("#resetForm");

function showReset() {
  $("#loginForm").hidden = true;
  resetForm.hidden = false;
  $("#resetStep1").hidden = false;
  $("#resetStep2").hidden = true;
  $("#resetError").textContent = "";
  setTimeout(() => $("#sendCode").focus(), 30);
}

function backToLogin(message) {
  resetForm.hidden = true;
  $("#loginForm").hidden = false;
  $("#loginError").textContent = "";
  $("#loginOk").hidden = !message;
  $("#loginOk").textContent = message || "";
  ["#resetCode", "#resetPw", "#resetPw2"].forEach((s) => ($(s).value = ""));
  setTimeout(() => $("#password").focus(), 30);
}

async function requestCode(btn) {
  btn.disabled = true;
  $("#resetError").textContent = "";
  try {
    const r = await api("POST", "/forgot");
    $("#resetStep1").hidden = true;
    $("#resetStep2").hidden = false;
    if (r.demoCode) {
      // Online demo (GitHub Pages): there's no server terminal, so the code is shown here.
      $("#resetStep2 .sub").innerHTML = `Online demo: there's no server terminal here, so your code is <b>${esc(r.demoCode)}</b>. When you run Aria yourself, it only appears in the server terminal.`;
    }
    if (r.alreadySent) $("#resetError").textContent = "A code was sent less than a minute ago. Use that one, or wait a moment and send a new one.";
    $("#resetCode").focus();
  } catch (err) {
    $("#resetError").textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

$("#forgotLink").addEventListener("click", showReset);
$("#backToLogin").addEventListener("click", () => backToLogin());
$("#sendCode").addEventListener("click", (e) => requestCode(e.currentTarget));
$("#resendCode").addEventListener("click", (e) => requestCode(e.currentTarget));

resetForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const pw = $("#resetPw").value;
  if (pw !== $("#resetPw2").value) {
    $("#resetError").textContent = "The two new passwords don't match.";
    return;
  }
  const btn = resetForm.querySelector('button[type="submit"]');
  btn.disabled = true;
  $("#resetError").textContent = "";
  try {
    await api("POST", "/reset", { code: $("#resetCode").value, password: pw });
    backToLogin("Password reset. Sign in with your new password.");
  } catch (err) {
    $("#resetError").textContent = err.message;
    if (/expired|Too many/.test(err.message)) {
      $("#resetStep2").hidden = true;
      $("#resetStep1").hidden = false;
    }
  } finally {
    btn.disabled = false;
  }
});

// ---------------- shell ----------------
const PAGES = {
  overview: { title: "Overview", crumb: "Dashboard", render: renderOverview },
  conversations: { title: "Conversations", crumb: "Support", render: renderConversations },
  tickets: { title: "Tickets & callbacks", crumb: "Support", render: renderTickets },
  kb: { title: "Knowledge base", crumb: "Content", render: renderKb },
  orders: { title: "Orders", crumb: "Content", render: renderOrders },
  settings: { title: "Assistant settings", crumb: "Configuration", render: renderSettings },
};

let pollTimer;
async function route() {
  clearInterval(pollTimer);
  const [, name = "overview", id] = location.hash.split("/");
  const page = PAGES[name] || PAGES.overview;
  const key = PAGES[name] ? name : "overview";
  $$(".side-nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === key));
  $("#pageTitle").textContent = page.title;
  $("#crumb").textContent = page.crumb;
  $("#topActions").innerHTML = "";
  document.title = `${page.title} · Aria Admin`;
  $("#sidebar").classList.remove("open");
  if (!$("#drawer").classList.contains("open")) $("#scrim").hidden = true;
  try {
    if (view.dataset.page !== key || !id) {
      view.dataset.page = key;
      view.innerHTML = `<div class="empty">Loading…</div>`;
      await page.render();
    }
    if (key === "conversations" && id) openConversation(id);
    else closeDrawer(true);
  } catch (err) {
    if (err.message !== "Signed out") view.innerHTML = `<div class="card empty">Couldn't load this page: ${esc(err.message)}</div>`;
  }
}
window.addEventListener("hashchange", route);

function actions(html) {
  $("#topActions").innerHTML = html;
}

async function refreshBadges() {
  try {
    const s = await api("GET", "/stats");
    const c = $("#ticketCount");
    c.textContent = s.totals.openTickets;
    c.hidden = !s.totals.openTickets;
    return s;
  } catch {
    return null;
  }
}

function setAssistantStatus(online) {
  const b = $("#brainStatus");
  b.classList.toggle("live", online);
  b.classList.toggle("demo", !online);
  b.querySelector("small").textContent = online ? "Online · taking conversations" : "Offline · showing offline message";
}

async function boot() {
  const me = await api("GET", "/me");
  $("#login").hidden = true;
  $("#app").hidden = false;
  setAssistantStatus(me.botEnabled);
  $("#pwBanner").hidden = !me.usingDefaultPassword;
  const demo = $("#demoBanner");
  demo.hidden = !me.staticDemo;
  if (me.staticDemo && !demo.dataset.bound) {
    demo.dataset.bound = "1";
    $("#resetDemo").onclick = async () => {
      if (!confirm("Reset the demo on this browser? Conversations, edits and your password go back to the starting sample data.")) return;
      await api("POST", "/reset-demo");
      location.reload();
    };
  }
  refreshBadges();
  view.dataset.page = "";
  route();
}

$("#menuBtn").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#scrim").hidden = false;
});

// ---------------- overview ----------------
async function renderOverview() {
  actions(`<button class="btn ghost sm" id="refresh" type="button">Refresh</button>`);
  $("#refresh").onclick = () => renderOverview();
  const s = await refreshBadges();
  if (!s) throw new Error("Couldn't load stats");
  const t = s.totals;
  view.innerHTML = `
    ${s.hasSamples ? `<div class="banner" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0">
      <span>Includes sample conversations and tickets so the dashboard isn't empty. Real ones appear as customers talk to Aria.</span>
      <button class="btn gold sm" id="clearSamples" type="button">Remove sample data</button></div>` : ""}
    <div class="kpis">
      <div class="kpi"><span>Conversations</span><b>${t.conversations}</b><small>${t.today} today</small></div>
      <div class="kpi"><span>Resolved by Aria</span><b>${t.resolutionRate}%</b><small>${t.escalations} handed to a person</small></div>
      <div class="kpi"><span>Satisfaction</span><b>${t.csat === null ? "–" : t.csat + "%"}</b><small>${t.ratings} rating${t.ratings === 1 ? "" : "s"}</small></div>
      <div class="kpi"><span>Open tickets</span><b>${t.openTickets}</b><small>${t.urgentTickets} high or urgent</small></div>
      <div class="kpi"><span>Avg. customer turns</span><b>${t.avgTurns}</b><small>per conversation</small></div>
      <div class="kpi"><span>Callbacks booked</span><b>${t.scheduledCallbacks}</b><small>waiting for a call</small></div>
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><div><h2>Conversations per day</h2><p>Last 7 days · hover a bar for details</p></div></div>
        <div class="chart" id="dayChart"></div>
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Recent conversations</h2></div><a href="#/conversations">View all</a></div>
        <div class="recent">${s.recent.length ? s.recent.map((c) => `
          <a href="#/conversations/${esc(c.id)}">
            <span class="p">${esc(c.preview || "(no message)")}</span>
            <span class="w">${ago(c.updatedAt)} · ${c.turns} turn${c.turns === 1 ? "" : "s"}</span>
            ${pill(c.status, STATUS_PILL[c.status])}
          </a>`).join("") : `<div class="empty">No conversations yet.</div>`}</div>
      </section>
    </div>
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><div><h2>Customer mood</h2><p>The tone Aria picked for each reply</p></div></div>
        ${hbars(s.moods.map((m) => ({ name: MOODS[m.mood] || m.mood, count: m.count })), "replies")}
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Actions taken</h2><p>Tools Aria used to help</p></div></div>
        ${hbars(s.tools.map((x) => ({ name: TOOLS[x.tool] || x.tool, count: x.count })), "uses")}
      </section>
    </div>`;
  drawDayChart($("#dayChart"), s.days);
  const clear = $("#clearSamples");
  if (clear) clear.onclick = async () => {
    if (!confirm("Remove all sample conversations, tickets and callbacks? Real data is kept.")) return;
    await api("POST", "/clear-samples");
    toast("Sample data removed");
    renderOverview();
  };
  pollTimer = setInterval(() => {
    if (view.dataset.page === "overview" && !document.hidden && !$("#drawer").classList.contains("open")) renderOverview();
  }, 20000);
}

function hbars(rows, unit) {
  if (!rows.length) return `<div class="empty">Nothing yet.</div>`;
  const max = Math.max(...rows.map((r) => r.count));
  return `<div class="hbars" role="list">${rows.map((r) => `
    <div class="hbar" role="listitem" aria-label="${esc(r.name)}: ${r.count} ${unit}">
      <span class="name">${esc(r.name)}</span>
      <span class="track"><span class="fill" style="width:${Math.max(3, (r.count / max) * 100)}%"></span></span>
      <span class="num">${r.count}</span>
    </div>`).join("")}</div>`;
}

function drawDayChart(host, days) {
  const W = 640, H = 230, L = 30, R = 8, T = 20, B = 28;
  const maxVal = Math.max(...days.map((d) => d.count), 0);
  const top = Math.max(4, Math.ceil(maxVal / 2) * 2);
  const band = (W - L - R) / days.length;
  const bw = Math.min(44, band * 0.52);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const peak = days.reduce((a, d, i) => (d.count > days[a].count ? i : a), 0);
  const ticks = [0, top / 2, top];
  const bar = (x, yTop, w, h) => {
    if (h <= 0) return "";
    const r = Math.min(4, h, w / 2);
    return `M${x},${yTop + h}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yTop + h}Z`;
  };
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Conversations per day, last 7 days: ${days.map((d) => `${d.label} ${d.count}`).join(", ")}">
    <g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join("")}</g>
    <g class="axis">${ticks.map((v) => `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${days.map((d, i) => `<text x="${L + band * i + band / 2}" y="${H - 8}" text-anchor="middle">${i === days.length - 1 ? "Today" : esc(d.label)}</text>`).join("")}</g>
    ${days.map((d, i) => {
      const x = L + band * i + (band - bw) / 2;
      const yt = y(d.count);
      const h = y(0) - yt;
      const showVal = d.count > 0 && (i === peak || i === days.length - 1);
      return `<g data-i="${i}">
        <rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${H - T - B}"/>
        <path class="bar ${i === days.length - 1 ? "today" : ""}" d="${bar(x, yt, bw, h)}"/>
        ${showVal ? `<text class="val" x="${x + bw / 2}" y="${yt - 6}" text-anchor="middle">${d.count}</text>` : ""}
      </g>`;
    }).join("")}
  </svg>`;
  const tip = $("#tip");
  $$("g[data-i]", host).forEach((g) => {
    const d = days[g.dataset.i];
    const hit = g.querySelector(".hit");
    hit.addEventListener("mouseenter", () => {
      g.querySelector(".bar")?.classList.add("hover");
      const r = g.querySelector(".bar")?.getBoundingClientRect() || hit.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(d.label)} ${esc(d.date.slice(5))}</b> · ${d.count} conversation${d.count === 1 ? "" : "s"}${d.escalated ? ` · ${d.escalated} escalated` : ""}`;
      tip.style.left = r.left + r.width / 2 + "px";
      tip.style.top = (d.count ? r.top : hit.getBoundingClientRect().bottom - 30) + "px";
      tip.hidden = false;
    });
    hit.addEventListener("mouseleave", () => {
      g.querySelector(".bar")?.classList.remove("hover");
      tip.hidden = true;
    });
  });
}

// ---------------- conversations ----------------
const convState = { status: "all", q: "" };

async function renderConversations() {
  actions(`<button class="btn ghost sm" id="refresh" type="button">Refresh</button>`);
  $("#refresh").onclick = () => loadConversations();
  view.innerHTML = `
    <div class="toolbar">
      <div class="tabs" id="convTabs">${["all", "active", "escalated", "resolved"].map((s) => `<button type="button" data-s="${s}" class="${convState.status === s ? "on" : ""}">${label(s)[0].toUpperCase() + label(s).slice(1)}</button>`).join("")}</div>
      <label class="search"><svg viewBox="0 0 24 24"><path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5Zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z"/></svg>
        <input class="input" id="convSearch" placeholder="Search what customers said…" value="${esc(convState.q)}" aria-label="Search conversations" /></label>
    </div>
    <div id="convTable"><div class="empty">Loading…</div></div>`;
  $("#convTabs").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    convState.status = b.dataset.s;
    $$("#convTabs button").forEach((x) => x.classList.toggle("on", x === b));
    loadConversations();
  };
  let deb;
  $("#convSearch").oninput = (e) => {
    clearTimeout(deb);
    deb = setTimeout(() => { convState.q = e.target.value.trim(); loadConversations(); }, 250);
  };
  await loadConversations();
  pollTimer = setInterval(() => {
    if (view.dataset.page === "conversations" && !document.hidden && !$("#drawer").classList.contains("open")) loadConversations();
  }, 15000);
}

async function loadConversations() {
  const qs = new URLSearchParams({ status: convState.status, q: convState.q });
  const list = await api("GET", "/conversations?" + qs);
  const host = $("#convTable");
  if (!host) return;
  if (!list.length) {
    host.innerHTML = `<div class="card empty">${convState.q || convState.status !== "all" ? "No conversations match." : "No conversations yet. Open the live assistant and say hi."}</div>`;
    return;
  }
  host.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>Last activity</th><th>Customer said</th><th>Turns</th><th>Mood</th><th>Actions</th><th>Rating</th><th>Status</th></tr></thead>
    <tbody>${list.map((c) => `
      <tr class="clickable" data-id="${esc(c.id)}" tabindex="0">
        <td><span class="when">${ago(c.updatedAt)}</span></td>
        <td><div class="preview">${esc(c.preview)}</div>${c.sample ? `<span class="tchip">sample</span>` : ""}</td>
        <td>${c.turns}</td>
        <td>${c.lastMood ? esc(MOODS[c.lastMood] || c.lastMood) : "–"}</td>
        <td><div class="chips">${c.tools.map((t) => `<span class="tchip">${esc(TOOLS[t] || t)}</span>`).join("") || "–"}</div></td>
        <td>${ratingPill(c.rating)}</td>
        <td>${pill(c.status, STATUS_PILL[c.status])}</td>
      </tr>`).join("")}</tbody></table></div>`;
  $$("tr.clickable", host).forEach((tr) => {
    const go = () => (location.hash = `#/conversations/${tr.dataset.id}`);
    tr.onclick = go;
    tr.onkeydown = (e) => { if (e.key === "Enter") go(); };
  });
}

async function openConversation(id) {
  const drawer = $("#drawer");
  let c;
  try {
    c = await api("GET", "/conversations/" + encodeURIComponent(id));
  } catch (err) {
    toast(err.message, true);
    location.hash = "#/conversations";
    return;
  }
  drawer.innerHTML = `
    <div class="drawer-head">
      <div>
        <h2>Conversation</h2>
        <p>Started ${dt(c.startedAt)}${c.sample ? " · sample" : ""}</p>
        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">${pill(c.status, STATUS_PILL[c.status])}${ratingPill(c.rating)}</div>
      </div>
      <button class="icon-btn" id="closeDrawer" type="button" aria-label="Close"><svg viewBox="0 0 24 24"><path d="m19 6.4-1.4-1.4L12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6z"/></svg></button>
    </div>
    <div class="drawer-body">
      <div class="thread">${c.messages.map((m) => `
        <div class="bubble ${m.role === "user" ? "user" : "assistant"}">
          <span class="btext">${esc(m.text || (m.tools?.length ? "(used tools, no reply text)" : ""))}</span>${m.interrupted ? ` <span class="cut">(interrupted)</span>` : ""}
          <div class="bmeta">
            <span>${dt(m.at)}</span>
            ${m.mood ? `<span>· ${esc(MOODS[m.mood] || m.mood)}</span>` : ""}
            ${(m.tools || []).map((t) => `<span class="tchip">${esc(TOOLS[t] || t)}</span>`).join("")}
          </div>
        </div>`).join("")}
      </div>
      ${c.feedback ? `<div class="card"><b>Customer feedback</b><p style="margin:6px 0 0">${esc(c.feedback)}</p></div>` : ""}
      ${c.tickets.length ? `<div class="linked"><b>Linked tickets</b>${c.tickets.map((t) => `<a class="item" href="#/tickets"><div><h3>${esc(t.id)} · ${esc(t.summary)}</h3></div><div class="actions">${pill(t.status, STATUS_PILL[t.status])}</div></a>`).join("")}</div>` : ""}
    </div>
    <div class="drawer-foot">
      <label class="field"><span>Internal note</span><textarea id="convNote" rows="2" placeholder="Only admins see this">${esc(c.adminNote || "")}</textarea></label>
      <div class="row">
        <select class="input" id="convStatus" aria-label="Conversation status">${["active", "escalated", "resolved"].map((s) => `<option value="${s}" ${c.status === s ? "selected" : ""}>${label(s)}</option>`).join("")}</select>
        <button class="btn primary" id="convSave" type="button">Save</button>
        <button class="btn danger" id="convDelete" type="button">Delete</button>
      </div>
    </div>`;
  drawer.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
  $("#scrim").hidden = false;
  drawer.focus();
  $("#closeDrawer").onclick = () => (location.hash = "#/conversations");
  $("#convSave").onclick = async () => {
    await api("PATCH", "/conversations/" + encodeURIComponent(c.id), { status: $("#convStatus").value, note: $("#convNote").value });
    toast("Conversation updated");
    loadConversations();
    location.hash = "#/conversations";
  };
  $("#convDelete").onclick = async () => {
    if (!confirm("Delete this conversation? This can't be undone.")) return;
    await api("DELETE", "/conversations/" + encodeURIComponent(c.id));
    toast("Conversation deleted");
    location.hash = "#/conversations";
    loadConversations();
  };
}

function closeDrawer(silent) {
  const d = $("#drawer");
  d.classList.remove("open");
  d.setAttribute("aria-hidden", "true");
  if ($("#sidebar") && !$("#sidebar").classList.contains("open")) $("#scrim").hidden = true;
  if (!silent && location.hash.split("/")[2]) location.hash = "#/" + location.hash.split("/")[1];
}

$("#scrim").addEventListener("click", () => {
  $("#sidebar").classList.remove("open");
  if ($("#drawer").classList.contains("open")) closeDrawer();
  else $("#scrim").hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#modal").hidden) return closeModal();
  if ($("#drawer").classList.contains("open")) closeDrawer();
});

// ---------------- tickets & callbacks ----------------
let ticketTab = "tickets";

async function renderTickets() {
  view.innerHTML = `
    <div class="toolbar"><div class="tabs" id="tTabs">
      <button type="button" data-t="tickets" class="${ticketTab === "tickets" ? "on" : ""}">Tickets</button>
      <button type="button" data-t="callbacks" class="${ticketTab === "callbacks" ? "on" : ""}">Callbacks</button>
    </div></div>
    <div id="tBody"><div class="empty">Loading…</div></div>`;
  $("#tTabs").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    ticketTab = b.dataset.t;
    $$("#tTabs button").forEach((x) => x.classList.toggle("on", x === b));
    loadTicketTab();
  };
  await loadTicketTab();
}

async function loadTicketTab() {
  const host = $("#tBody");
  if (ticketTab === "callbacks") {
    const list = await api("GET", "/callbacks");
    host.innerHTML = list.length ? `<div class="list">${list.map((c) => `
      <div class="item" data-id="${esc(c.id)}">
        <div><h3>${esc(c.timeWindow)}</h3><p>${esc(c.topic)}</p>
          <div class="meta">Booked ${ago(c.createdAt)}${c.conversationId ? ` · <a href="#/conversations/${esc(c.conversationId)}" style="color:var(--green)">View conversation</a>` : ""}${c.sample ? ` · <span class="tchip">sample</span>` : ""}</div></div>
        <div class="actions">${pill(c.status, STATUS_PILL[c.status])}
          <select class="input cb-status" aria-label="Callback status">${["scheduled", "done", "missed"].map((s) => `<option value="${s}" ${c.status === s ? "selected" : ""}>${label(s)}</option>`).join("")}</select></div>
      </div>`).join("")}</div>` : `<div class="card empty">No callbacks booked yet.</div>`;
    $$(".cb-status", host).forEach((sel) => (sel.onchange = async () => {
      await api("PATCH", "/callbacks/" + sel.closest(".item").dataset.id, { status: sel.value });
      toast("Callback updated");
      loadTicketTab();
    }));
    return;
  }
  const list = await api("GET", "/tickets");
  const order = { open: 0, in_progress: 1, resolved: 2 };
  list.sort((a, b) => order[a.status] - order[b.status] || new Date(b.createdAt) - new Date(a.createdAt));
  host.innerHTML = list.length ? `<div class="list">${list.map((t) => `
    <div class="item" data-id="${esc(t.id)}">
      <div>
        <h3>${esc(t.id)} · ${esc(t.summary)}</h3>
        <div class="meta">${pill(t.priority, PRIORITY_PILL[t.priority])}${pill(t.category)} Opened ${ago(t.createdAt)}${t.conversationId ? ` · <a href="#/conversations/${esc(t.conversationId)}" style="color:var(--green)">View conversation</a>` : ""}${t.sample ? ` · <span class="tchip">sample</span>` : ""}</div>
      </div>
      <div class="actions">
        <select class="input t-priority" aria-label="Priority">${["low", "normal", "high", "urgent"].map((p) => `<option value="${p}" ${t.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select>
        <select class="input t-status" aria-label="Status">${["open", "in_progress", "resolved"].map((s) => `<option value="${s}" ${t.status === s ? "selected" : ""}>${label(s)}</option>`).join("")}</select>
      </div>
      ${(t.notes || []).length ? `<div class="notes">${t.notes.map((n) => `<div class="note"><b>${dt(n.at)}</b> · ${esc(n.text)}</div>`).join("")}</div>` : ""}
      <form class="note-form"><input class="input" placeholder="Add a note for the team…" aria-label="Add note" maxlength="1000" /><button class="btn ghost sm" type="submit">Add note</button></form>
    </div>`).join("")}</div>` : `<div class="card empty">No tickets yet. Aria opens one whenever a customer needs a person.</div>`;
  $$(".item", host).forEach((item) => {
    const id = item.dataset.id;
    const patch = async (body, msg) => {
      await api("PATCH", "/tickets/" + id, body);
      toast(msg);
      refreshBadges();
      loadTicketTab();
    };
    item.querySelector(".t-status").onchange = (e) => patch({ status: e.target.value }, "Ticket status updated");
    item.querySelector(".t-priority").onchange = (e) => patch({ priority: e.target.value }, "Priority updated");
    item.querySelector(".note-form").onsubmit = (e) => {
      e.preventDefault();
      const v = e.target.querySelector("input").value.trim();
      if (v) patch({ note: v }, "Note added");
    };
  });
}

// ---------------- knowledge base ----------------
let kbCache = [];

async function renderKb() {
  actions(`<button class="btn primary sm" id="newArticle" type="button">+ New article</button>`);
  $("#newArticle").onclick = () => articleModal();
  kbCache = await api("GET", "/kb");
  view.innerHTML = `
    <section class="card">
      <div class="card-head"><div><h2>Test a question</h2><p>See which article Aria would find for something a customer might say.</p></div></div>
      <div class="tester"><input class="input" id="kbTest" placeholder="e.g. I forgot my password" aria-label="Test question" /></div>
      <div class="tester-out" id="kbOut">Type a question to test.</div>
    </section>
    <div class="kb-grid">${kbCache.map((a) => `
      <article class="card kb-card" data-id="${esc(a.id)}">
        <h3>${esc(a.title)}</h3>
        <p>${esc(a.body)}</p>
        <div class="kw">${(a.keywords || []).map((k) => `<span class="tchip">${esc(k)}</span>`).join("")}</div>
        <div class="foot"><span>Updated ${ago(a.updatedAt)}</span>
          <span><button class="btn text sm kb-edit" type="button">Edit</button><button class="btn text sm kb-del" type="button" style="color:var(--rose-ink)">Delete</button></span></div>
      </article>`).join("") || `<div class="card empty">No articles yet.</div>`}</div>`;
  $("#kbTest").oninput = (e) => {
    const hits = scoreKb(e.target.value);
    $("#kbOut").innerHTML = !e.target.value.trim() ? "Type a question to test."
      : hits.length ? `Aria would answer from <b>${esc(hits[0].title)}</b>${hits[1] ? `, then <b>${esc(hits[1].title)}</b>` : ""}.`
      : "No article matches. Aria would offer a ticket or a callback. Consider adding keywords or a new article.";
  };
  $$(".kb-card").forEach((card) => {
    const a = kbCache.find((x) => x.id === card.dataset.id);
    card.querySelector(".kb-edit").onclick = () => articleModal(a);
    card.querySelector(".kb-del").onclick = async () => {
      if (!confirm(`Delete "${a.title}"? Aria will stop using it right away.`)) return;
      await api("DELETE", "/kb/" + a.id);
      toast("Article deleted");
      renderKb();
    };
  });
}

// mirrors server/tools.js searchKb()
function scoreKb(query) {
  const q = query.toLowerCase();
  return kbCache
    .map((a) => {
      let s = 0;
      for (const k of a.keywords || []) if (k && q.includes(k.toLowerCase())) s += 2;
      for (const w of a.title.toLowerCase().split(/\W+/)) if (w.length > 3 && q.includes(w)) s += 1;
      return { a, s };
    })
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .slice(0, 2)
    .map((x) => x.a);
}

function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="modal-card">${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) closeModal(); };
  setTimeout(() => m.querySelector("input, textarea, select")?.focus(), 30);
  return m;
}
function closeModal() {
  $("#modal").hidden = true;
  $("#modal").innerHTML = "";
}

function articleModal(a) {
  const m = openModal(`
    <h2>${a ? "Edit article" : "New article"}</h2>
    <form class="form" id="artForm">
      <label class="field"><span>Title</span><input name="title" required maxlength="120" value="${esc(a?.title)}" /></label>
      <label class="field"><span>Answer</span><textarea name="body" required maxlength="1200" rows="4">${esc(a?.body)}</textarea><small>Write it the way Aria should say it: short and friendly.</small></label>
      <label class="field"><span>Keywords</span><input name="keywords" value="${esc((a?.keywords || []).join(", "))}" placeholder="password, reset, locked out" /><small>Comma separated. Customers' words that should find this article.</small></label>
      <div class="form-actions"><button class="btn text" type="button" id="artCancel">Cancel</button><button class="btn primary" type="submit">${a ? "Save changes" : "Add article"}</button></div>
    </form>`);
  $("#artCancel", m).onclick = closeModal;
  $("#artForm", m).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = { title: f.get("title"), body: f.get("body"), keywords: f.get("keywords") };
    try {
      if (a) await api("PUT", "/kb/" + a.id, body);
      else await api("POST", "/kb", body);
      closeModal();
      toast(a ? "Article saved" : "Article added. Aria can use it now.");
      renderKb();
    } catch (err) {
      toast(err.message, true);
    }
  };
}

// ---------------- orders ----------------
async function renderOrders() {
  const { orders, statuses } = await api("GET", "/orders");
  view.innerHTML = `
    <p style="margin:0;color:var(--muted)">These are the orders Aria looks up. Change a status or delivery estimate and Aria says the new version on its next reply.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Order</th><th>Items</th><th>Status</th><th>Arriving</th><th>Latest scan</th><th>Carrier</th><th>Total</th><th></th></tr></thead>
      <tbody>${orders.map((o) => `
        <tr data-id="${esc(o.id)}">
          <td><b>#${esc(o.id)}</b><div class="when">${esc(o.placed)}</div></td>
          <td>${esc(o.items.join(", "))}</td>
          <td><select class="input" name="status">${Object.entries(statuses).map(([k, v]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></td>
          <td><input class="input" name="eta" value="${esc(o.eta)}" maxlength="120" aria-label="Arriving" /></td>
          <td><input class="input" name="lastScan" value="${esc(o.lastScan)}" maxlength="120" aria-label="Latest scan" /></td>
          <td><input class="input" name="carrier" value="${esc(o.carrier)}" maxlength="60" aria-label="Carrier" style="min-width:90px" /></td>
          <td>$${Number(o.total).toFixed(2)}</td>
          <td><button class="btn primary sm" type="button" disabled>Save</button></td>
        </tr>`).join("")}</tbody></table></div>`;
  $$("tbody tr", view).forEach((tr) => {
    const btn = tr.querySelector("button");
    tr.addEventListener("input", () => (btn.disabled = false));
    tr.addEventListener("change", () => (btn.disabled = false));
    btn.onclick = async () => {
      const body = Object.fromEntries($$("input, select", tr).map((i) => [i.name, i.value]));
      try {
        await api("PUT", "/orders/" + tr.dataset.id, body);
        btn.disabled = true;
        toast(`Order #${tr.dataset.id} updated`);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}

// ---------------- settings ----------------
async function renderSettings() {
  const [s, me] = await Promise.all([api("GET", "/settings"), api("GET", "/me")]);
  view.innerHTML = `
    <div class="settings-grid">
      <form class="card form" id="setForm">
        <div class="card-head" style="margin:0"><div><h2>Personality</h2><p>How Aria introduces itself and sounds. Changes apply to the next reply.</p></div></div>
        <div class="row">
          <label class="field"><span>Assistant name</span><input name="assistantName" maxlength="40" value="${esc(s.assistantName)}" required /></label>
          <label class="field"><span>Company name</span><input name="companyName" maxlength="40" value="${esc(s.companyName)}" required /></label>
        </div>
        <label class="field"><span>Greeting</span><input name="greeting" maxlength="400" value="${esc(s.greeting)}" required /><small>Spoken after "Good morning!" when a customer starts talking.</small></label>
        <label class="field"><span>When Aria doesn't understand</span><textarea name="fallbackMessage" maxlength="400" rows="2" required>${esc(s.fallbackMessage || "")}</textarea><small>Said the first time Aria can't work out what a customer wants.</small></label>
        <label class="field"><span>Default voice speed <output id="rateOut">${Number(s.defaultVoiceRate).toFixed(2)}×</output></span><input type="range" name="defaultVoiceRate" min="0.8" max="1.3" step="0.05" value="${s.defaultVoiceRate}" /></label>
        <div class="switch">
          <div><b>Assistant online</b><small>When off, customers get the offline message below instead of Aria.</small></div>
          <label><input type="checkbox" name="botEnabled" ${s.botEnabled ? "checked" : ""} /><span class="track"></span></label>
        </div>
        <label class="field"><span>Offline message</span><textarea name="offlineMessage" maxlength="400" rows="2" required>${esc(s.offlineMessage)}</textarea></label>
        <div class="form-actions"><span style="color:var(--dim);font-size:12.5px">Last saved ${ago(s.updatedAt)}</span><button class="btn primary" type="submit">Save settings</button></div>
      </form>
      <div style="display:grid;gap:18px">
        <section class="card">
          <div class="card-head"><div><h2>Voice engine</h2><p>How Aria listens, understands and speaks</p></div></div>
          <dl class="dl">
            <div><dt>Status</dt><dd>${s.botEnabled ? pill("Online", "green") : pill("Offline", "gold")}</dd></div>
            <div><dt>Listening</dt><dd>Browser speech recognition</dd></div>
            <div><dt>Understanding</dt><dd>Built-in support engine</dd></div>
            <div><dt>Speaking</dt><dd>Browser voices, mood-aware</dd></div>
            <div><dt>API keys needed</dt><dd>None</dd></div>
          </dl>
          <p style="color:var(--muted);font-size:13px;margin:12px 0 0">Voice input works in Chrome, Edge and Safari. Customers can always type instead.</p>
        </section>
        <section class="card" id="security">
          <div class="card-head"><div><h2>Password</h2><p>${me.usingDefaultPassword ? "You're still on the default password." : me.passwordChangedAt ? `Last changed ${ago(me.passwordChangedAt)}.` : "A custom password is set in .env."} Sessions last 12 hours.</p></div></div>
          <form class="pw-form" id="pwForm" autocomplete="off">
            <label class="field"><span>Current password</span><input type="password" name="current" autocomplete="current-password" required /></label>
            <label class="field"><span>New password</span><input type="password" name="next" autocomplete="new-password" minlength="8" required /><small>At least 8 characters.</small></label>
            <label class="field"><span>Confirm new password</span><input type="password" name="confirm" autocomplete="new-password" minlength="8" required /></label>
            <button class="btn primary" type="submit">Change password</button>
            <small style="color:var(--dim)">Changing it signs out every other device. Forgot it? Use "Forgot password?" on the sign-in page.</small>
          </form>
        </section>
      </div>
    </div>`;
  const pwForm = $("#pwForm");
  pwForm.onsubmit = async (e) => {
    e.preventDefault();
    const { current, next, confirm: again } = Object.fromEntries(new FormData(pwForm).entries());
    if (next !== again) return toast("The two new passwords don't match.", true);
    const btn = pwForm.querySelector("button");
    btn.disabled = true;
    try {
      await api("POST", "/password", { current, next });
      pwForm.reset();
      $("#pwBanner").hidden = true;
      toast("Password changed. Other devices have been signed out.");
      renderSettings();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };

  const form = $("#setForm");
  form.defaultVoiceRate.oninput = (e) => ($("#rateOut").textContent = Number(e.target.value).toFixed(2) + "×");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const body = Object.fromEntries(f.entries());
    body.botEnabled = form.botEnabled.checked;
    body.defaultVoiceRate = Number(body.defaultVoiceRate);
    try {
      await api("PUT", "/settings", body);
      setAssistantStatus(body.botEnabled);
      toast("Settings saved. Aria will use them on the next reply.");
      renderSettings();
    } catch (err) {
      toast(err.message, true);
    }
  };
}

// ---------------- start ----------------
boot().catch(() => showLogin());
