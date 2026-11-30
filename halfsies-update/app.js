import { computeShares } from "./splits.js";

/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: carry on */ } };
const today = () => new Date().toLocaleDateString("en-CA");
const toPence = (s) => {
  const n = Number(String(s).replace(/[,\s£€$]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const shortDate = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const monthLabel = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

const CATS = {
  food: ["Food", '<path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-2 1-3 4-3 8h3v10"/>'],
  drinks: ["Drinks", '<path d="M6 3h12l-5 8v8h3M8 19h5M13 11 6 3"/>'],
  stays: ["Stays", '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-8v6M6.5 11.5h.01"/>'],
  travel: ["Travel", '<path d="M5 16V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8M5 12h14M5 16h14v2H5zM8 18v2M16 18v2"/>'],
  groceries: ["Groceries", '<path d="M3 4h2l2 12h11l2-8H6M9 20h.01M17 20h.01"/>'],
  fun: ["Fun", '<path d="M4 8h16v3a2 2 0 0 0 0 3v3H4v-3a2 2 0 0 0 0-3zM14 8v9"/>'],
  other: ["Other", '<path d="M5 12h.01M12 12h.01M19 12h.01"/>'],
};
const icon = (c) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(CATS[c] || CATS.other)[1]}</svg>`;
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#F5B82E"/><path d="M16 1a15 15 0 0 0 0 30z" fill="#177A4E"/></svg>';

// Each person gets a steady colour from their id, so they look the same on every phone.
const TINTS = ["#F5B82E", "#F28B6B", "#6CC4A1", "#8DB4F2", "#C6A2EA", "#F3A6C4", "#A6D36B"];
function avatar(id, name) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const initial = String(name || "?").trim().charAt(0).toUpperCase() || "?";
  return `<span class="av" style="--av:${TINTS[h % TINTS.length]}" aria-hidden="true">${esc(initial)}</span>`;
}
const EMPTY_ART = `<svg class="empty-art" viewBox="0 0 120 90" aria-hidden="true">
  <rect x="22" y="10" width="62" height="74" rx="6" transform="rotate(-8 53 47)" fill="var(--sunk)"/>
  <rect x="36" y="6" width="62" height="74" rx="6" fill="var(--surface)" stroke="var(--line)" stroke-width="1.5"/>
  <path d="M46 22h30M46 32h42M46 42h24" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
  <circle cx="84" cy="64" r="15" fill="var(--accent)"/><path d="M84 49a15 15 0 0 0 0 30z" fill="var(--owed)"/>
</svg>`;

/* ---------- API ---------- */
async function fetchApi(method, path, body) {
  const res = await fetch(`api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "We couldn't reach the server. Check your connection and try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}
const api = window.HALFSIES_DEMO?.api || fetchApi;
const isDemo = !!window.HALFSIES_DEMO;

/* ---------- state ---------- */
const state = { group: null, me: null, tab: "expenses", who: "all", owes: "mine", showPaid: false, loadError: null };
const G = () => state.group;
const money = (p) => new Intl.NumberFormat("en-GB", { style: "currency", currency: G()?.currency || "GBP" }).format(p / 100);
const symbol = () => new Intl.NumberFormat("en-GB", { style: "currency", currency: G()?.currency || "GBP" }).formatToParts(0).find((x) => x.type === "currency").value;
const nameOf = (id) => G().members.find((m) => m.id === id)?.name || "Someone";
const you = (id) => (id === state.me ? "You" : nameOf(id));

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}

async function act(fn, okMsg) {
  try {
    const g = await fn();
    if (g?.members) state.group = g;
    render();
    if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

/* ---------- home ---------- */
function renderHome() {
  const recent = load("halfsies:recent", []);
  $("#app").innerHTML = `
  <main class="wrap">
    <header class="home-hero">
      <div class="logo">${LOGO} Halfsies</div>
      <h1>Split it. Then see exactly where the <em>total</em> came from.</h1>
      <p>Start a group, send your friends the link, and add costs as you go. Nobody needs an account.</p>
      <ul class="perks">
        <li>No sign-ups</li><li>Every penny adds up</li><li>Works on any phone</li>
      </ul>
    </header>
    <div class="preview" aria-hidden="true">
      <div class="preview-card">
        <div class="row between"><span class="eyebrow">Lisbon weekend</span><span class="av-stack">${avatar("a", "Maya")}${avatar("bb", "Jon")}${avatar("c", "Priya")}</span></div>
        <div class="preview-amt">You're owed £41.50</div>
        <div class="preview-line"><span class="cat" data-cat="food">${icon("food")}</span><span class="grow">Dinner at Bar Douro<small>You paid £96.00</small></span><b class="owed">+£64.00</b></div>
        <div class="preview-line"><span class="cat" data-cat="travel">${icon("travel")}</span><span class="grow">Taxi from the airport<small>Jon paid £30.00</small></span><b class="owe">£10.00</b></div>
        <div class="preview-line"><span class="cat" data-cat="drinks">${icon("drinks")}</span><span class="grow">Sunset drinks<small>Priya paid £37.50</small></span><b class="owe">£12.50</b></div>
      </div>
    </div>
    <form class="panel" id="new-group" autocomplete="off">
      <h2 style="font-size:1.375rem">Start a group</h2>
      <label class="field"><span>Group name</span><input type="text" id="g-name" maxlength="60" placeholder="Lisbon weekend" required></label>
      <label class="field"><span>Your name</span><input type="text" id="g-me" maxlength="60" placeholder="Your first name" required></label>
      <div class="field"><span>Friends</span>
        <div class="stack" id="g-friends"></div>
        <button type="button" class="link small" id="g-add" style="align-self:flex-start">Add another</button>
        <span class="muted small" style="font-weight:400">You can also add people later, or they can add themselves from the link.</span>
      </div>
      <label class="field"><span>Currency</span>
        <select id="g-cur">${["GBP", "EUR", "USD", "CHF", "CAD", "AUD"].map((c) => `<option>${c}</option>`).join("")}</select>
      </label>
      <p class="error" id="g-err" hidden></p>
      <button class="btn gold wide" id="g-go">Create group</button>
    </form>
    ${recent.length ? `<section class="panel"><span class="eyebrow">Your groups</span><div class="recent">
      ${recent.map((r) => `<a href="#${esc(r.id)}"><span class="row">${avatar(r.id, r.name)}<span>${esc(r.name)}</span></span><span class="muted">Open →</span></a>`).join("")}
    </div></section>` : ""}
  </main>`;

  const addFriend = () => {
    const i = document.createElement("input");
    i.type = "text"; i.maxLength = 60; i.placeholder = "Friend's name"; i.className = "friend";
    i.setAttribute("aria-label", "Friend's name");
    $("#g-friends").append(i);
    return i;
  };
  addFriend(); addFriend();
  $("#g-add").onclick = () => addFriend().focus();
  $("#new-group").onsubmit = async (ev) => {
    ev.preventDefault();
    const me = $("#g-me").value.trim();
    const members = [me, ...$$(".friend").map((i) => i.value.trim()).filter(Boolean)];
    const err = $("#g-err");
    err.hidden = true;
    $("#g-go").disabled = true;
    try {
      const g = await api("POST", "/groups", { name: $("#g-name").value, currency: $("#g-cur").value, members });
      save(`halfsies:me:${g.id}`, g.members[0].id);
      location.hash = g.id;
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
      $("#g-go").disabled = false;
    }
  };
}

/* ---------- who are you ---------- */
function renderJoin() {
  const g = G();
  $("#app").innerHTML = `
  <main class="wrap">
    <button class="logo" id="home">${LOGO} Halfsies</button>
    <div class="panel">
      <span class="eyebrow">You've been invited to</span>
      <h1 style="font-size:2rem;overflow-wrap:anywhere">${esc(g.name)}</h1>
      <p class="muted">Which one is you? We'll remember on this device.</p>
      <div class="chips">${g.members.map((m) => `<button class="chip" data-me="${m.id}">${esc(m.name)}</button>`).join("")}</div>
      <form id="join" class="stack" autocomplete="off">
        <label class="field"><span>Not listed?</span><input type="text" id="j-name" maxlength="60" placeholder="Your name" required></label>
        <button class="btn ghost">Add me to the group</button>
      </form>
    </div>
  </main>`;
  $("#home").onclick = goHome;
  $$("[data-me]").forEach((b) => { b.onclick = () => setMe(b.dataset.me); });
  $("#join").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const updated = await api("POST", `/groups/${g.id}/members`, { name: $("#j-name").value });
      state.group = updated;
      setMe(updated.members[updated.members.length - 1].id);
    } catch (e) { toast(e.message); }
  };
}
function setMe(id) {
  state.me = id;
  save(`halfsies:me:${G().id}`, id);
  render();
}
function goHome() { if (isDemo) return; location.hash = ""; }

/* ---------- group ---------- */
function totals() {
  const g = G();
  const total = g.expenses.reduce((a, e) => a + e.amount, 0);
  const myShare = g.expenses.reduce((a, e) => a + (e.shares[state.me] || 0), 0);
  return { total, myShare };
}

/*
 * One line per person per expense: "Becca owes Cynthia £24.25 for House Groceries".
 * Nothing is merged across expenses or rerouted to other people, so each item can be
 * marked paid on its own. Payments are matched to items between the same two people:
 * first a payment of exactly an item's amount (oldest item first), then any money left
 * over (older or partial payments) goes to that pair's oldest unpaid items.
 */
function ledger() {
  const g = G();
  const items = [];
  for (const e of byDate(g.expenses)) {
    for (const [from, amount] of Object.entries(e.shares)) {
      if (from === e.paidBy || !(amount > 0)) continue;
      items.push({ key: `${e.id}:${from}`, exp: e, from, to: e.paidBy, amount, paid: 0, payId: null });
    }
  }
  const pairKey = (a, b) => `${a}>${b}`;
  const pays = [...g.payments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((p) => ({ ...p, left: p.amount }));
  const byPair = (list) => {
    const m = new Map();
    for (const x of list) {
      const k = pairKey(x.from, x.to);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(x);
    }
    return m;
  };
  const itemPairs = byPair(items);
  for (const [k, ps] of byPair(pays)) {
    const its = itemPairs.get(k) || [];
    for (const p of ps) {
      const d = its.find((i) => i.paid === 0 && i.amount === p.amount);
      if (d) { d.paid = d.amount; d.payId = p.id; p.left = 0; }
    }
    for (const p of ps) {
      for (const d of its) {
        if (p.left <= 0) break;
        const take = Math.min(p.left, d.amount - d.paid);
        if (take > 0) { d.paid += take; p.left -= take; }
      }
    }
  }
  for (const d of items) d.left = d.amount - d.paid;
  return items;
}

function renderGroup() {
  const g = G();
  const { total, myShare } = totals();
  const mine = g.balances[state.me] || 0;
  const headline = mine === 0 ? "You're all square" : mine > 0 ? `You're owed ${money(mine)}` : `You owe ${money(-mine)}`;
  $("#app").innerHTML = `
  <main class="wrap">
    ${isDemo ? '<p class="demo-note">Preview with made-up sample data. Changes here aren\'t saved.</p>' : ""}
    <div class="topbar">
      <button class="logo" id="home">${LOGO} Halfsies</button>
      <button class="btn ghost small" id="share">Invite friends</button>
    </div>
    <section class="hero">
      <div class="row between"><h1>${esc(g.name)}</h1>
        <span class="av-stack">${g.members.slice(0, 4).map((m) => avatar(m.id, m.name)).join("")}${g.members.length > 4 ? `<span class="av av-more">+${g.members.length - 4}</span>` : ""}</span></div>
      <div class="stack" style="gap:6px">
        <div class="hero-amt num">${esc(headline)}</div>
        <button class="link" style="align-self:flex-start" id="see-mine">See how this adds up</button>
      </div>
      <div class="hero-stats">
        <div><b class="num">${money(total)}</b><span>Group total</span></div>
        <div><b class="num">${money(myShare)}</b><span>Your share</span></div>
        <div><b class="num">${g.members.length}</b><span>${g.members.length === 1 ? "Person" : "People"}</span></div>
      </div>
    </section>
    <nav class="tabs" role="tablist">
      ${[["expenses", "Expenses"], ["balances", "Balances"], ["breakdown", "Breakdown"]].map(([k, l]) =>
        `<button role="tab" data-tab="${k}" aria-selected="${state.tab === k}">${l}</button>`).join("")}
    </nav>
    <div id="tab">${{ expenses: viewExpenses, balances: viewBalances, breakdown: viewBreakdown }[state.tab]()}</div>
  </main>
  <div class="fab-bar"><button class="btn gold" id="add">Add an expense</button></div>`;

  $("#home").onclick = goHome;
  $("#add").onclick = () => openExpense();
  $("#share").onclick = shareLink;
  $("#see-mine").onclick = () => showBreakdown(state.me);
  $$("[data-tab]").forEach((b) => { b.onclick = () => { state.tab = b.dataset.tab; render(); }; });
  $$("[data-exp]").forEach((b) => { b.onclick = () => openReceipt(b.dataset.exp); });
  $$("[data-who]").forEach((b) => { b.onclick = () => showBreakdown(b.dataset.who); });
  bindItemButtons();
  $$("[data-owes]").forEach((b) => { b.onclick = () => { state.owes = b.dataset.owes; render(); }; });
  const showPaid = $("#show-paid");
  if (showPaid) showPaid.onclick = () => { state.showPaid = !state.showPaid; render(); };
  $$("[data-undo]").forEach((b) => {
    b.onclick = () => act(() => api("DELETE", `/groups/${g.id}/payments/${b.dataset.undo}`), "Payment removed");
  });
  const people = $("#people");
  if (people) people.onclick = openPeople;
  const inv = $("#empty-invite");
  if (inv) inv.onclick = shareLink;
}

function showBreakdown(who) {
  state.tab = "breakdown";
  state.who = who;
  render();
  $(".tabs").scrollIntoView({ block: "start", behavior: "smooth" });
}

async function shareLink() {
  if (isDemo) return toast("In the live app, this copies the group link.");
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied. Send it to your friends.");
  } catch {
    openSheet(`<div class="sheet-head"><h2>Invite friends</h2><button class="close" aria-label="Close" data-close>✕</button></div>
      <p class="muted">Anyone with this link can view and edit the group, so share it only with the people in it.</p>
      <input type="text" readonly value="${esc(url)}" aria-label="Group link" id="share-url">`);
    $("#share-url").select();
  }
}

function viewExpenses() {
  const g = G();
  if (!g.expenses.length) {
    return `<div class="empty">${EMPTY_ART}<h2>Nothing here yet</h2>
      <p class="muted">Add the first cost, or invite your friends so they can add theirs.</p>
      <button class="link" id="empty-invite">Copy the invite link</button></div>`;
  }
  const sorted = [...g.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const months = new Map();
  for (const e of sorted) {
    const k = monthLabel(e.date);
    if (!months.has(k)) months.set(k, []);
    months.get(k).push(e);
  }
  const myItems = new Map(ledger().filter((d) => d.from === state.me).map((d) => [d.exp.id, d]));
  return `<div class="stack">${[...months].map(([label, list]) => `
    <span class="eyebrow month">${esc(label)}</span>
    <div class="list">${list.map((e) => {
      const share = e.shares[state.me] || 0;
      const iPaid = e.paidBy === state.me;
      const lent = e.amount - share;
      const side = iPaid
        ? (lent > 0 ? `<b class="owed num">+${money(lent)}</b><span class="small muted">you lent</span>` : `<b class="num">${money(0)}</b><span class="small muted">just you</span>`)
        : (share > 0
          ? (myItems.get(e.id)?.left <= 0
            ? `<b class="num muted">${money(share)}</b><span class="small owed">✓ paid back</span>`
            : `<b class="owe num">${money(share)}</b><span class="small muted">your share</span>`)
          : `<b class="muted">Not in this</b>`);
      return `<button class="item" data-exp="${e.id}">
        <span class="cat" data-cat="${esc(e.category)}">${icon(e.category)}</span>
        <span class="grow"><span class="item-title">${esc(e.description)}</span><br>
          <span class="small muted">${esc(you(e.paidBy))} paid <span class="num">${money(e.amount)}</span> · ${shortDate(e.date)}</span></span>
        <span class="item-side">${side}</span></button>`;
    }).join("")}</div>`).join("")}</div>`;
}

function viewBalances() {
  const g = G();
  const max = Math.max(1, ...Object.values(g.balances).map(Math.abs));
  const sorted = [...g.members].sort((a, b) => (g.balances[b.id] || 0) - (g.balances[a.id] || 0));
  const pays = [...g.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<div class="stack" style="gap:20px">
    ${viewOwes()}
    <section><div class="row between" style="padding:0 2px 8px"><span class="eyebrow">Who's up, who's down</span><button class="link small" id="people">Manage people</button></div>
      <div class="list">${sorted.map((m) => {
        const v = g.balances[m.id] || 0;
        const w = (Math.abs(v) / max) * 50;
        return `<button class="bal" data-who="${m.id}">
          <span class="row">${avatar(m.id, m.name)}<b>${esc(m.name)}${m.id === state.me ? " (you)" : ""}</b></span>
          <span class="num ${v > 0 ? "owed" : v < 0 ? "owe" : "muted"}">${v > 0 ? "+" : v < 0 ? "−" : ""}${money(Math.abs(v))}</span>
          <span class="track"><i class="${v >= 0 ? "pos" : "neg"}" style="width:${w}%"></i></span>
        </button>`;
      }).join("")}</div>
      <p class="muted small" style="padding:8px 2px 0">Tap a name to see how their number adds up.</p>
    </section>
    ${pays.length ? `<section><span class="eyebrow">Payments made</span><div class="list">${pays.map((p) => `
      <div class="pay"><span class="grow">${esc(you(p.from))} paid ${esc(you(p.to))} <span class="num" style="font-weight:600">${money(p.amount)}</span><br><span class="small muted">${shortDate(p.date)}</span></span>
      <button class="btn ghost small" data-undo="${p.id}">Undo</button></div>`).join("")}</div></section>` : ""}
  </div>`;
}

/* ---------- item-by-item payments ---------- */
// The tick/undo control for one person's share of one expense.
function itemAction(d) {
  if (d.left <= 0) {
    return `<span class="paid-tag">✓ Paid</span>${d.payId ? `<button class="link small" data-unmark="${esc(d.payId)}" aria-label="Undo ${esc(nameOf(d.from))}'s payment for ${esc(d.exp.description)}">Undo</button>` : ""}`;
  }
  return `<button class="btn small" data-mark="${esc(d.key)}" aria-label="Mark ${esc(nameOf(d.from))}'s ${money(d.left)} for ${esc(d.exp.description)} as paid">Mark paid</button>`;
}

function bindItemButtons(root = document) {
  const g = G();
  $$("[data-mark]", root).forEach((b) => {
    b.onclick = async () => {
      const d = ledger().find((x) => x.key === b.dataset.mark);
      if (!d || d.left <= 0) return render();
      b.disabled = true;
      const ok = await act(() => api("POST", `/groups/${g.id}/payments`, { from: d.from, to: d.to, amount: d.left, date: today() }),
        `${you(d.from)} paid ${you(d.to)} for ${d.exp.description}`);
      if (!ok) b.disabled = false;
      else if (sheetOpen() && b.dataset.sheet) openReceipt(d.exp.id);
    };
  });
  $$("[data-unmark]", root).forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const ok = await act(() => api("DELETE", `/groups/${g.id}/payments/${b.dataset.unmark}`), "Marked as not paid");
      if (!ok) b.disabled = false;
      else if (sheetOpen() && b.dataset.sheet) openReceipt(b.dataset.sheet);
    };
  });
}

function viewOwes() {
  const all = ledger();
  const mineOnly = state.owes === "mine";
  const scoped = mineOnly ? all.filter((d) => d.from === state.me || d.to === state.me) : all;
  const paidCount = scoped.filter((d) => d.left <= 0).length;
  const shown = state.showPaid ? scoped : scoped.filter((d) => d.left > 0);

  // One card per "who pays whom", listing only the expenses those two actually shared.
  const pairs = new Map();
  for (const d of shown) {
    const k = `${d.from}>${d.to}`;
    if (!pairs.has(k)) pairs.set(k, { from: d.from, to: d.to, items: [] });
    pairs.get(k).items.push(d);
  }
  const left = (p) => p.items.reduce((a, d) => a + d.left, 0);
  const cards = [...pairs.values()].sort((a, b) =>
    (b.from === state.me) - (a.from === state.me) || left(b) - left(a) || nameOf(a.from).localeCompare(nameOf(b.from)));

  const filter = `<div class="chips" role="group" aria-label="Whose payments to show">
    <button class="chip" data-owes="mine" aria-pressed="${mineOnly}">Just mine</button>
    <button class="chip" data-owes="all" aria-pressed="${!mineOnly}">Everyone</button>
  </div>`;
  const toggle = paidCount ? `<button class="link small" id="show-paid" style="align-self:flex-start">${state.showPaid ? "Hide" : "Show"} paid items (${paidCount})</button>` : "";

  const body = cards.length ? cards.map((p) => {
    const rem = left(p);
    return `<div class="list owes-card">
      <div class="pay owes-head"><span class="av-pair">${avatar(p.from, nameOf(p.from))}<span class="arrow">→</span>${avatar(p.to, nameOf(p.to))}</span>
        <span class="grow"><b>${esc(you(p.from))}</b> ${p.from === state.me ? "owe" : "owes"} <b>${esc(you(p.to))}</b></span>
        <span class="num ${rem > 0 ? "owe" : "owed"}" style="font-weight:600">${rem > 0 ? money(rem) : "Settled"}</span></div>
      ${p.items.map((d) => `<div class="pay owes-item${d.left <= 0 ? " is-paid" : ""}">
        <span class="cat" data-cat="${esc(d.exp.category)}">${icon(d.exp.category)}</span>
        <span class="grow"><span class="item-title">${esc(d.exp.description)}</span><br>
          <span class="small muted">${shortDate(d.exp.date)} · <span class="num">${money(d.amount)}</span>${d.paid > 0 && d.left > 0 ? ` · <span class="num">${money(d.left)}</span> left` : ""}</span></span>
        <span class="owes-act">${itemAction(d)}</span></div>`).join("")}
    </div>`;
  }).join("") : `<div class="empty">${EMPTY_ART}<h2>${mineOnly ? "You're all paid up" : "Everyone's paid up"}</h2><p class="muted">Nothing left to pay right now.</p></div>`;

  return `<section class="stack" style="gap:12px"><span class="eyebrow">Who owes what, item by item</span>${filter}${body}${toggle}</section>`;
}

/* ---------- breakdown ---------- */
function bars(rows) {
  const total = rows.reduce((a, [, v]) => a + v, 0) || 1;
  const max = Math.max(1, ...rows.map(([, v]) => v));
  return rows.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
    <div class="r-bar"><span>${esc(CATS[c][0])}</span><div><i style="width:${(v / max) * 100}%"></i></div>
    <span class="num">${money(v)} · ${Math.round((v / total) * 100)}%</span></div>`).join("");
}
const byDate = (list) => [...list].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

function viewBreakdown() {
  const g = G();
  if (state.who !== "all" && !g.members.some((m) => m.id === state.who)) state.who = "all";
  const chips = `<div class="chips" role="group" aria-label="Choose whose breakdown to see">
    <button class="chip" data-who="all" aria-pressed="${state.who === "all"}">Whole group</button>
    ${g.members.map((m) => `<button class="chip" data-who="${m.id}" aria-pressed="${state.who === m.id}">${avatar(m.id, m.name)}${esc(m.name)}</button>`).join("")}
  </div>`;
  if (!g.expenses.length) return `<div class="stack">${chips}<div class="empty">${EMPTY_ART}<h2>No costs to break down yet</h2><p class="muted">Add an expense and it will appear here.</p></div></div>`;
  return `<div class="stack">${chips}${state.who === "all" ? receiptGroup() : receiptPerson(state.who)}</div>`;
}

function receiptGroup() {
  const g = G();
  const cats = Object.keys(CATS).map((c) => [c, g.expenses.filter((e) => e.category === c).reduce((a, e) => a + e.amount, 0)]);
  const total = g.expenses.reduce((a, e) => a + e.amount, 0);
  return `<article class="receipt">
    <div class="r-head"><span class="eyebrow">Whole group</span><h2>${esc(g.name)}</h2></div>
    <hr class="r-rule">
    <span class="eyebrow">By category</span>${bars(cats)}
    <hr class="r-rule">
    <span class="eyebrow">Paid vs share</span>
    ${g.members.map((m) => {
      const paid = g.expenses.filter((e) => e.paidBy === m.id).reduce((a, e) => a + e.amount, 0);
      const share = g.expenses.reduce((a, e) => a + (e.shares[m.id] || 0), 0);
      return `<div class="r-line r-item"><span>${esc(m.name)}<small>paid ${money(paid)}</small></span><span>${money(share)}</span></div>`;
    }).join("")}
    <hr class="r-rule">
    <span class="eyebrow">Every expense</span>
    ${byDate(g.expenses).map((e) => `<div class="r-line r-item"><span>${esc(e.description)}<small>${shortDate(e.date)} · ${esc(nameOf(e.paidBy))} paid</small></span><span>${money(e.amount)}</span></div>`).join("")}
    <hr class="r-rule">
    <div class="r-line r-total"><span>TOTAL</span><span>${money(total)}</span></div>
  </article>`;
}

function receiptPerson(id) {
  const g = G();
  const mine = byDate(g.expenses.filter((e) => e.shares[id] || e.paidBy === id));
  const share = g.expenses.reduce((a, e) => a + (e.shares[id] || 0), 0);
  const paid = g.expenses.filter((e) => e.paidBy === id).reduce((a, e) => a + e.amount, 0);
  const sent = g.payments.filter((p) => p.from === id);
  const got = g.payments.filter((p) => p.to === id);
  const sum = (l) => l.reduce((a, p) => a + p.amount, 0);
  const net = g.balances[id] || 0;
  const cats = Object.keys(CATS).map((c) => [c, g.expenses.filter((e) => e.category === c).reduce((a, e) => a + (e.shares[id] || 0), 0)]);
  const verdict = net > 0 ? "IS OWED" : net < 0 ? "OWES" : "ALL SQUARE";
  return `<article class="receipt">
    <div class="r-head"><span class="eyebrow">Itemised for</span><h2>${esc(nameOf(id))}</h2><span class="muted">${esc(g.name)}</span></div>
    <hr class="r-rule">
    ${share ? `<span class="eyebrow">Where the money went</span>${bars(cats)}<hr class="r-rule">` : ""}
    <span class="eyebrow">Item by item</span>
    ${mine.map((e) => {
      const s = e.shares[id] || 0;
      const tail = e.paidBy === id ? "paid the bill" : `${nameOf(e.paidBy)} paid`;
      return `<div class="r-line r-item"><span>${esc(e.description)}<small>${shortDate(e.date)} · ${money(e.amount)} total · ${esc(tail)}</small></span><span>${money(s)}</span></div>`;
    }).join("") || '<span class="muted">Not in any expenses yet.</span>'}
    <hr class="r-rule">
    <div class="r-line"><span>Share of costs</span><span>${money(share)}</span></div>
    <div class="r-line"><span>Paid for the group</span><span>−${money(paid)}</span></div>
    ${sent.length ? `<div class="r-line"><span>Payments sent</span><span>−${money(sum(sent))}</span></div>` : ""}
    ${got.length ? `<div class="r-line"><span>Payments received</span><span>+${money(sum(got))}</span></div>` : ""}
    <hr class="r-rule">
    <div class="r-line r-total ${net > 0 ? "owed" : net < 0 ? "owe" : ""}"><span>${verdict}</span><span>${money(Math.abs(net))}</span></div>
  </article>`;
}

/* ---------- sheets ---------- */
function openSheet(html) {
  const root = $("#sheet-root");
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  $(".overlay").addEventListener("mousedown", (e) => { if (e.target.classList.contains("overlay")) closeSheet(); });
  $$("[data-close]", root).forEach((b) => { b.onclick = closeSheet; });
  document.addEventListener("keydown", escClose);
}
function escClose(e) { if (e.key === "Escape") closeSheet(); }
function closeSheet() {
  $("#sheet-root").innerHTML = "";
  document.removeEventListener("keydown", escClose);
}
const sheetOpen = () => !!$("#sheet-root").firstChild;

function openReceipt(id) {
  const g = G();
  const e = g.expenses.find((x) => x.id === id);
  if (!e) return;
  const rows = Object.entries(e.shares).sort((a, b) => b[1] - a[1]);
  const how = { equal: "Split equally", exact: "Split by exact amounts", percent: "Split by percentage", shares: "Split by shares" }[e.mode];
  const owed = ledger().filter((d) => d.exp.id === id);
  openSheet(`
    <div class="sheet-head"><span class="row"><span class="cat">${icon(e.category)}</span><span class="eyebrow">${esc(CATS[e.category][0])}</span></span><button class="close" aria-label="Close" data-close>✕</button></div>
    <article class="receipt">
      <div class="r-head"><h2>${esc(e.description)}</h2><span class="muted">${shortDate(e.date)} · ${esc(nameOf(e.paidBy))} paid</span></div>
      <hr class="r-rule">
      <span class="eyebrow">${how}</span>
      ${rows.map(([m, v]) => `<div class="r-line"><span>${esc(nameOf(m))}</span><span>${money(v)}</span></div>`).join("")}
      <hr class="r-rule">
      <div class="r-line r-total"><span>TOTAL</span><span>${money(e.amount)}</span></div>
    </article>
    ${owed.length ? `<section class="stack" style="gap:8px"><span class="eyebrow">Paid back to ${esc(you(e.paidBy))}?</span>
      <div class="list">${owed.map((d) => `<div class="pay owes-item${d.left <= 0 ? " is-paid" : ""}">
        ${avatar(d.from, nameOf(d.from))}<span class="grow"><b>${esc(you(d.from))}</b><br><span class="small muted num">${money(d.amount)}${d.paid > 0 && d.left > 0 ? ` · ${money(d.left)} left` : ""}</span></span>
        <span class="owes-act">${itemAction(d)}</span></div>`).join("")}</div></section>` : ""}
    <div class="sheet-actions" id="r-actions">
      <button class="btn ghost" id="r-edit">Edit</button>
      <button class="btn danger" id="r-del">Delete</button>
    </div>`);
  $$("[data-mark], [data-unmark]", $("#sheet-root")).forEach((b) => { b.dataset.sheet = id; });
  bindItemButtons($("#sheet-root"));
  $("#r-edit").onclick = () => openExpense(e);
  $("#r-del").onclick = () => {
    $("#r-actions").innerHTML = `<p class="grow small" style="flex-basis:100%">Delete “${esc(e.description)}” for everyone?</p>
      <button class="btn ghost" id="r-no">Keep it</button><button class="btn danger" id="r-yes">Delete</button>`;
    $("#r-no").onclick = () => openReceipt(id);
    $("#r-yes").onclick = async () => {
      if (await act(() => api("DELETE", `/groups/${g.id}/expenses/${id}`), "Expense deleted")) closeSheet();
    };
  };
}

function openExpense(existing) {
  const g = G();
  const d = {
    mode: existing?.mode || "equal",
    category: existing?.category || "food",
    values: {},
    included: {},
  };
  for (const m of g.members) {
    const s = existing?.split.find((x) => x.memberId === m.id);
    d.included[m.id] = existing ? !!s : true;
    if (s && existing.mode === "exact") d.values[m.id] = (s.value / 100).toFixed(2);
    else if (s && existing.mode !== "equal") d.values[m.id] = String(s.value);
  }
  openSheet(`
    <div class="sheet-head"><h2>${existing ? "Edit expense" : "Add an expense"}</h2><button class="close" type="button" aria-label="Close" data-close>✕</button></div>
    <form id="exp" class="stack" style="gap:16px" autocomplete="off" novalidate>
      <div class="amount-field"><b>${esc(symbol())}</b><input id="x-amt" inputmode="decimal" placeholder="0.00" aria-label="Amount" value="${existing ? (existing.amount / 100).toFixed(2) : ""}"></div>
      <label class="field"><span>What was it for?</span><input type="text" id="x-desc" maxlength="120" placeholder="Dinner at Bar Douro" value="${esc(existing?.description || "")}"></label>
      <div class="two">
        <label class="field"><span>Paid by</span><select id="x-paid">${g.members.map((m) => `<option value="${m.id}" ${m.id === (existing?.paidBy || state.me) ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Date</span><input type="date" id="x-date" value="${existing?.date || today()}"></label>
      </div>
      <div class="field"><span>Category</span><div class="chips" id="x-cats">
        ${Object.entries(CATS).map(([k, [l]]) => `<button type="button" class="chip" data-cat="${k}" aria-pressed="${k === d.category}">${icon(k)}${l}</button>`).join("")}
      </div></div>
      <div class="field"><span>How should it be split?</span>
        <div class="seg" id="x-mode">${[["equal", "Equally"], ["exact", "Amounts"], ["percent", "Percent"], ["shares", "Shares"]].map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${k === d.mode}">${l}</button>`).join("")}</div>
      </div>
      <div class="split-rows" id="x-rows"></div>
      <p class="left" id="x-left"></p>
      <p class="error" id="x-err" hidden></p>
      <button class="btn gold wide">${existing ? "Save changes" : "Add expense"}</button>
    </form>`);

  const amount = () => toPence($("#x-amt").value);
  const entries = () => g.members.filter((m) => d.included[m.id]).map((m) => {
    const raw = d.values[m.id] ?? "";
    if (d.mode === "equal") return { memberId: m.id, value: 1 };
    if (d.mode === "exact") return { memberId: m.id, value: raw === "" ? 0 : toPence(raw) };
    return { memberId: m.id, value: raw === "" ? 0 : Number(raw) };
  });

  function refresh() {
    const a = amount();
    const result = a > 0 ? computeShares(a, d.mode, entries()) : { shares: {} };
    for (const m of g.members) {
      const el = $(`[data-share="${m.id}"]`);
      if (el) el.textContent = result.shares?.[m.id] ? money(result.shares[m.id]) : "";
    }
    const left = $("#x-left");
    left.className = "left";
    if (!(a > 0)) { left.textContent = ""; return; }
    if (d.mode === "exact") {
      const diff = a - entries().reduce((s, e) => s + (e.value || 0), 0);
      left.textContent = diff === 0 ? "Adds up" : diff > 0 ? `${money(diff)} left to assign` : `${money(-diff)} too much`;
      left.classList.add(diff === 0 ? "owed" : "owe");
    } else if (d.mode === "percent") {
      const sum = entries().reduce((s, e) => s + (e.value || 0), 0);
      const ok = Math.abs(sum - 100) <= 0.001;
      left.textContent = ok ? "Adds up to 100%" : `${+(100 - sum).toFixed(2)}% left to assign`;
      left.classList.add(ok ? "owed" : "owe");
    } else {
      left.textContent = "";
    }
  }

  function rows() {
    $("#x-rows").innerHTML = g.members.map((m) => {
      const input = d.mode === "equal" ? "" : `<input inputmode="decimal" id="v-${m.id}" data-val="${m.id}" aria-label="${esc(m.name)} ${d.mode}"
        placeholder="${d.mode === "exact" ? "0.00" : d.mode === "percent" ? "%" : "1"}" value="${esc(d.values[m.id] ?? "")}" ${d.included[m.id] ? "" : "disabled"}>`;
      return `<div class="split-row"><label><input type="checkbox" data-inc="${m.id}" ${d.included[m.id] ? "checked" : ""}> ${avatar(m.id, m.name)}${esc(m.name)}</label>
        ${input}<span class="share num" data-share="${m.id}"></span></div>`;
    }).join("");
    $$("[data-inc]").forEach((c) => {
      c.onchange = () => { d.included[c.dataset.inc] = c.checked; rows(); };
    });
    $$("[data-val]").forEach((i) => {
      i.oninput = () => { d.values[i.dataset.val] = i.value; refresh(); };
    });
    refresh();
  }
  rows();

  $("#x-amt").oninput = refresh;
  $$("[data-cat]").forEach((b) => {
    b.onclick = () => { d.category = b.dataset.cat; $$("[data-cat]").forEach((x) => x.setAttribute("aria-pressed", x === b)); };
  });
  $$("[data-mode]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.mode === d.mode) return;
      d.mode = b.dataset.mode;
      d.values = {};
      if (d.mode === "shares") g.members.forEach((m) => { d.values[m.id] = "1"; });
      $$("[data-mode]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      rows();
    };
  });

  $("#exp").onsubmit = async (ev) => {
    ev.preventDefault();
    const err = $("#x-err");
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    err.hidden = true;
    const a = amount();
    if (!(a > 0)) return fail("Enter an amount above zero.");
    const description = $("#x-desc").value.trim();
    if (!description) return fail("Add a short description so everyone knows what this was.");
    const split = entries();
    const check = computeShares(a, d.mode, split);
    if (check.error) return fail(check.error);
    const body = { amount: a, description, paidBy: $("#x-paid").value, date: $("#x-date").value, category: d.category, mode: d.mode, split };
    const path = `/groups/${g.id}/expenses${existing ? `/${existing.id}` : ""}`;
    if (await act(() => api(existing ? "PUT" : "POST", path, body), existing ? "Saved" : "Expense added")) closeSheet();
  };
  if (!existing) $("#x-amt").focus();
}

function openPeople() {
  const g = G();
  openSheet(`
    <div class="sheet-head"><h2>Manage people</h2><button class="close" type="button" aria-label="Close" data-close>✕</button></div>
    <div class="stack">${g.members.map((m) => `
      <form class="name-row" data-person="${m.id}" autocomplete="off">
        <input type="text" maxlength="60" value="${esc(m.name)}" aria-label="Name" class="grow">
        <button class="btn ghost small">Rename</button>
        <button type="button" class="btn danger small" data-remove="${m.id}">Remove</button>
      </form>`).join("")}</div>
    <form class="name-row" id="p-add" autocomplete="off">
      <input type="text" maxlength="60" id="p-name" placeholder="New person's name" aria-label="New person's name" class="grow" required>
      <button class="btn small">Add</button>
    </form>
    <div class="row between"><span class="muted small">Using this device as ${esc(state.me ? nameOf(state.me) : "nobody")}</span><button class="link small" id="p-switch">Switch person</button></div>`);
  const again = (ok) => { if (ok) openPeople(); };
  $$("[data-person]").forEach((f) => {
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      again(await act(() => api("PATCH", `/groups/${g.id}/members/${f.dataset.person}`, { name: $("input", f).value }), "Renamed"));
    };
  });
  $$("[data-remove]").forEach((b) => {
    b.onclick = async () => {
      again(await act(() => api("DELETE", `/groups/${g.id}/members/${b.dataset.remove}`), "Removed"));
    };
  });
  $("#p-add").onsubmit = async (ev) => {
    ev.preventDefault();
    again(await act(() => api("POST", `/groups/${g.id}/members`, { name: $("#p-name").value }), "Added"));
  };
  $("#p-switch").onclick = () => {
    closeSheet();
    state.me = null;
    try { localStorage.removeItem(`halfsies:me:${g.id}`); } catch { /* fine */ }
    render();
  };
}

/* ---------- routing ---------- */
function render() {
  const app = $("#app");
  const g = G();
  if (state.loadError) {
    app.innerHTML = `<main class="wrap"><div class="empty"><h2>We couldn't open this group</h2>
      <p class="muted">${esc(state.loadError)}</p><button class="btn" id="back">Back to start</button></div></main>`;
    $("#back").onclick = goHome;
    return;
  }
  if (!g) return renderHome();
  if (state.me && !g.members.some((m) => m.id === state.me)) state.me = null;
  if (!state.me) return renderJoin();
  const y = window.scrollY;
  renderGroup();
  window.scrollTo(0, y);
}

async function openGroup(id) {
  state.loadError = null;
  $("#app").innerHTML = '<p class="loading">Opening your group…</p>';
  try {
    const g = await api("GET", `/groups/${id}`);
    state.group = g;
    state.me = load(`halfsies:me:${id}`, null);
    state.tab = "expenses";
    state.who = "all";
    const recent = load("halfsies:recent", []).filter((r) => r.id !== id);
    save("halfsies:recent", [{ id, name: g.name }, ...recent].slice(0, 8));
  } catch (e) {
    state.group = null;
    state.loadError = e.message;
  }
  render();
}

function route() {
  closeSheet();
  const id = location.hash.slice(1);
  if (/^[\w-]{10,40}$/.test(id)) return openGroup(id);
  state.group = null;
  state.loadError = null;
  render();
}

// Keep everyone's screen fresh: pick up friends' changes while the app is open.
setInterval(async () => {
  const g = G();
  if (!g || document.hidden || sheetOpen()) return;
  try {
    const fresh = await api("GET", `/groups/${g.id}`);
    if (fresh.updatedAt !== g.updatedAt && G()?.id === fresh.id) {
      state.group = fresh;
      render();
    }
  } catch { /* try again next tick */ }
}, 15000);

window.addEventListener("hashchange", route);

if (isDemo) {
  state.group = await api("GET", `/groups/${window.HALFSIES_DEMO.groupId}`);
  state.me = window.HALFSIES_DEMO.me;
  render();
} else {
  route();
}
