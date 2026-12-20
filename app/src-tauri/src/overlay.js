// Irish's game pull tab, injected into every account's roblox.com page.
//
// On a game's page (/games/<placeId>/…, or ?placeId=), a small tab sits on
// the right edge of the page. Pressing it slides a panel out with the game's
// name, its Place ID (press to copy), and buttons to open its servers in
// Irish or save the game. A press anywhere else, or the arrow, slides it
// back. On any other page the tab is gone.
//
// The page can't talk to Irish directly (account pages get no access to
// Irish's commands). The two buttons instead start a navigation to
// https://www.roblox.com/__irish/…, which Irish catches and cancels before
// it goes anywhere, then acts on in its own window.
//
// Everything lives in a closed shadow root, so roblox.com's styles and
// scripts don't touch it and it doesn't touch them.
(() => {
  if (window.top !== window || window.__irishOverlay) return;
  const ACCENT = "__ACCENT__";
  let saved = new Set(__SAVED__);

  const placeOf = (href) => {
    try {
      const u = new URL(href);
      if (!/(^|\.)roblox\.com$/i.test(u.hostname)) return null;
      const m = u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d{1,15})(?:\/|$)/i);
      const q = u.searchParams.get("placeId") || new URLSearchParams((u.hash.split("?")[1]) || "").get("placeId");
      const id = Number((m && m[1]) || q || NaN);
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    } catch {
      return null;
    }
  };
  const gameName = () => {
    const h = document.querySelector("h1.game-name, .game-title-container h1, h1");
    const t = (h && h.textContent.trim()) || document.title.replace(/\s*-\s*Roblox\s*$/i, "").trim();
    return t && t.length < 120 ? t : "";
  };

  const host = document.createElement("irish-pulltab");
  host.style.cssText = "all:initial;position:fixed;top:0;right:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
<style>
  :host { all: initial; }
  .wrap { position: fixed; top: 132px; right: 0; display: flex; align-items: flex-start;
    font: 13px/1.35 "Segoe UI", system-ui, sans-serif; color: #e8e8ec;
    transform: translateX(var(--shift)); transition: transform .22s cubic-bezier(.2,.8,.2,1); }
  .wrap[hidden] { display: none; }
  .tab { width: 22px; height: 64px; border: 1px solid #2e2e36; border-right: 0; border-radius: 8px 0 0 8px;
    background: #16161b; color: #c9c9d1; cursor: pointer; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 6px; padding: 0; }
  .tab:hover { color: #fff; background: #1d1d24; }
  .tab .dot { width: 6px; height: 6px; border-radius: 50%; background: ${ACCENT}; }
  .tab svg { transition: transform .22s; }
  .wrap.open .tab svg { transform: rotate(180deg); }
  .panel { width: 248px; box-sizing: border-box; padding: 12px; background: #16161b; border: 1px solid #2e2e36;
    border-right: 0; border-radius: 0 0 0 8px; }
  .k { font: 10.5px/1 ui-monospace, Consolas, monospace; letter-spacing: .08em; text-transform: uppercase; color: #8a8a96; }
  .name { margin: 4px 0 10px; font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .id { width: 100%; box-sizing: border-box; margin: 4px 0 12px; padding: 6px 8px; border: 1px solid #2e2e36; border-radius: 6px;
    background: #0e0e12; color: #e8e8ec; font: 12.5px ui-monospace, Consolas, monospace; text-align: left; cursor: pointer;
    display: flex; justify-content: space-between; }
  .id:hover { border-color: #4a4a55; }
  .id span:last-child { color: #8a8a96; font: 11px "Segoe UI", system-ui, sans-serif; }
  .row { display: flex; gap: 6px; }
  .btn { flex: 1; height: 30px; border-radius: 6px; border: 1px solid #2e2e36; background: #1f1f26; color: #e8e8ec;
    font: 600 12.5px "Segoe UI", system-ui, sans-serif; cursor: pointer; }
  .btn:hover { background: #26262f; }
  .btn.primary { background: ${ACCENT}; border-color: ${ACCENT}; color: #fff; }
  .btn.primary:hover { filter: brightness(1.1); }
  .btn:disabled { opacity: .55; cursor: default; filter: none; }
  .brand { margin-top: 10px; color: #6c6c78; font-size: 10.5px; }
</style>
<div class="wrap" hidden>
  <button class="tab" title="Irish: this game">
    <span class="dot"></span>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
  </button>
  <div class="panel">
    <div class="k">Game</div>
    <div class="name"></div>
    <div class="k">Place ID</div>
    <button class="id" title="Copy the Place ID"><span class="pid"></span><span class="hint">Copy</span></button>
    <div class="row">
      <button class="btn primary servers">Servers</button>
      <button class="btn save">Save game</button>
    </div>
    <div class="brand">Irish</div>
  </div>
</div>`;
  const wrap = root.querySelector(".wrap");
  const panel = root.querySelector(".panel");
  const nameEl = root.querySelector(".name");
  const pidEl = root.querySelector(".pid");
  const hint = root.querySelector(".hint");
  const saveBtn = root.querySelector(".save");

  let place = null;
  let open = false;
  const setOpen = (v) => {
    open = v;
    wrap.classList.toggle("open", v);
    wrap.style.setProperty("--shift", v ? "0px" : `${panel.offsetWidth || 248}px`);
  };
  const refreshSave = () => {
    const s = place != null && saved.has(place);
    saveBtn.disabled = s;
    saveBtn.textContent = s ? "Saved" : "Save game";
  };
  const tell = (action) => {
    const name = encodeURIComponent(nameEl.textContent || "");
    location.assign(`https://www.roblox.com/__irish/${action}?place=${place}&name=${name}`);
  };

  root.querySelector(".tab").addEventListener("click", () => setOpen(!open));
  root.querySelector(".id").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(String(place));
      hint.textContent = "Copied";
    } catch {
      hint.textContent = "Select it";
    }
    setTimeout(() => (hint.textContent = "Copy"), 1400);
  });
  root.querySelector(".servers").addEventListener("click", () => {
    tell("servers");
    setOpen(false);
  });
  saveBtn.addEventListener("click", () => {
    tell("save");
    saved.add(place);
    refreshSave();
  });
  // A press anywhere outside the tab and panel slides it back.
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (open && !e.composedPath().includes(host)) setOpen(false);
    },
    true,
  );

  // Roblox changes pages without full loads, so follow the address.
  let lastHref = "";
  const update = () => {
    if (!host.isConnected && document.documentElement) document.documentElement.appendChild(host);
    if (location.href !== lastHref) {
      lastHref = location.href;
      const p = placeOf(lastHref);
      if (p !== place) {
        place = p;
        wrap.hidden = p == null;
        if (p != null) {
          pidEl.textContent = String(p);
          refreshSave();
          setOpen(false);
          // A new game: slide out once so you notice it, like a notification.
          requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
        }
      }
    }
    if (place != null) nameEl.textContent = gameName() || "This game";
  };
  setInterval(update, 500);
  document.addEventListener("DOMContentLoaded", update);
  update();

  window.__irishOverlay = {
    setSaved(list) {
      saved = new Set(list);
      refreshSave();
    },
  };
})();
