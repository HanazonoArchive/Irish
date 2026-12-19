// Control window for the spike. Plain JS on purpose; the real app moves to React.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);
const selected = new Set();
let currentPlace = null;
let nextCursor = null;

function log(msg, isError = false) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString()}  ${msg}`;
  if (isError) li.className = "err";
  $("log").prepend(li);
}

// ---- disclaimer (first run) ----
function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

function showDisclaimer() {
  if (storageGet("rbxhub.agreed") === "1") return;
  const d = $("disclaimer");
  $("agree").addEventListener("change", (e) => { $("agree-btn").disabled = !e.target.checked; });
  $("agree-btn").addEventListener("click", () => { storageSet("rbxhub.agreed", "1"); d.close(); });
  d.addEventListener("cancel", (e) => e.preventDefault()); // Esc can't skip it
  d.showModal();
}

// ---- status ----
async function refreshStatus() {
  try {
    const status = await invoke("lock_status");
    const el = $("lock");
    el.textContent = status.startsWith("held") ? "held" : status.split(":")[0];
    el.title = status;
    el.className = "pill " + (status.startsWith("held") ? "good" : "bad");
    $("clients").textContent = String(await invoke("running"));
  } catch (e) { log(`status: ${e}`, true); }
}

// ---- accounts ----
async function loadAccounts() {
  const names = await invoke("list_accounts");
  const ul = $("accounts");
  ul.replaceChildren();
  for (const name of names) {
    const li = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = selected.has(name);
    box.style.flex = "0";
    box.addEventListener("change", () => (box.checked ? selected.add(name) : selected.delete(name)));
    const label = document.createElement("span");
    label.textContent = name;
    const open = document.createElement("button");
    open.textContent = "Window";
    open.addEventListener("click", () => openAccount(name));
    li.append(box, label, open);
    ul.append(li);
  }
  if (!names.length) {
    const p = document.createElement("li");
    p.className = "hint";
    p.textContent = "No accounts yet.";
    ul.append(p);
  }
}

async function openAccount(name) {
  try {
    await invoke("open_account", { name });
    await loadAccounts();
  } catch (e) { log(`open ${name}: ${e}`, true); }
}

$("add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("acct-name").value.trim();
  if (!name) return;
  await openAccount(name);
  selected.add(name);
  $("acct-name").value = "";
  await loadAccounts();
});

// ---- servers ----
function pingClass(p) {
  if (p == null) return "none";
  return p < 100 ? "good" : p < 200 ? "ok" : "bad";
}

function renderServers(page, append) {
  const grid = $("servers");
  if (!append) grid.replaceChildren();
  for (const s of page.data) {
    const card = document.createElement("div");
    card.className = "server";
    const id = document.createElement("div");
    id.className = "id";
    id.textContent = s.id;
    id.title = s.id;
    const stats = document.createElement("div");
    stats.className = "stats";
    const chip = document.createElement("span");
    chip.className = `chip ${pingClass(s.ping)}`;
    chip.textContent = s.ping == null ? "–" : `${s.ping}ms`;
    const players = document.createElement("span");
    players.className = "mono";
    players.textContent = `${s.playing}/${s.maxPlayers}`;
    stats.append(chip, players);
    const btn = document.createElement("button");
    btn.textContent = "Join selected";
    btn.addEventListener("click", () => joinSelected(s.id));
    card.append(id, stats, btn);
    grid.append(card);
  }
  if (!append && !page.data.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "No public servers with free slots right now.";
    grid.append(p);
  }
  nextCursor = page.nextPageCursor;
  $("more").hidden = !nextCursor;
}

async function loadServers(append = false) {
  try {
    const page = await invoke("list_servers", {
      placeId: currentPlace,
      cursor: append ? nextCursor : null,
    });
    renderServers(page, append);
    log(`loaded ${page.data.length} servers for place ${currentPlace}`);
  } catch (e) { log(`servers: ${e}`, true); }
}

$("place-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("place-id").value.trim();
  if (!/^\d+$/.test(v)) { log("Place ID must be a number", true); return; }
  currentPlace = Number(v);
  loadServers(false);
});
$("more").addEventListener("click", () => loadServers(true));

// ---- joining (spike 3) ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function joinSelected(jobId) {
  if (!currentPlace) { log("Load a Place ID first", true); return; }
  const names = [...selected];
  if (!names.length) { log("Tick at least one account on the left", true); return; }
  const gap = Math.max(0, Math.min(60, Number($("gap").value) || 0)) * 1000;
  for (let i = 0; i < names.length; i++) {
    try {
      await invoke("open_account", { name: names[i] });
      await invoke("join", { name: names[i], placeId: currentPlace, jobId });
      log(`${names[i]}: join page opened for ${jobId.slice(0, 8)}…`);
    } catch (e) { log(`${names[i]}: ${e}`, true); }
    if (i < names.length - 1 && gap) await sleep(gap);
  }
}

$("manual-form").addEventListener("submit", (e) => {
  e.preventDefault();
  joinSelected($("job-id").value.trim());
});

// The Rust side tells us when it caught a roblox-player: launch for an account.
listen("launched", ({ payload: [account, ok] }) => {
  log(ok ? `${account}: launch handed to Roblox ✔` : `${account}: Windows could not open Roblox`, !ok);
  setTimeout(refreshStatus, 4000);
});

// ---- start ----
showDisclaimer();
refreshStatus();
loadAccounts();
setInterval(refreshStatus, 3000);
