//! Run small scripts inside an account's roblox.com tab and read the result.
//!
//! This is how Irish learns which Roblox user a tab is logged in as, and
//! which friends are in a game, without ever touching the login cookie:
//! roblox.com's own page makes the request, Irish only sees the answer.

use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Webview;

static SEQ: AtomicU64 = AtomicU64::new(1);

/// Who is logged in, or `null`.
pub const IDENTITY_JS: &str = r#"(async () => {
  if (!/(^|\.)roblox\.com$/.test(location.hostname)) return null;
  const m = document.querySelector('meta[name="user-data"]');
  if (m && m.dataset && /^\d+$/.test(m.dataset.userid || ""))
    return { id: Number(m.dataset.userid), name: m.dataset.name || "", displayName: m.dataset.displayname || "" };
  const r = await fetch("https://users.roblox.com/v1/users/authenticated", { credentials: "include" });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? { id: u.id, name: u.name || "", displayName: u.displayName || "" } : null;
})()"#;

/// A one-time login ticket for launching Roblox as this page's account.
/// roblox.com makes it from the page's own session; the cookie stays there.
/// Works from any roblox.com page, but on www.roblox.com the browser checks
/// the cross-site request first; from an auth.roblox.com page it's same-site.
pub const TICKET_JS: &str = r#"(async () => {
  const same = location.origin === "https://auth.roblox.com";
  const url = same ? "/v1/authentication-ticket" : "https://auth.roblox.com/v1/authentication-ticket";
  let token = "";
  for (let i = 0; i < 2; i++) {
    // Roblox answers 415 without a JSON body.
    const headers = { "content-type": "application/json", "x-csrf-token": token };
    if (same) headers["RBXAuthenticationNegotiation"] = "1";
    const r = await fetch(url, { method: "POST", credentials: "include", headers, body: "{}" });
    if (r.status === 403 && r.headers.get("x-csrf-token")) { token = r.headers.get("x-csrf-token"); continue; }
    if (r.status === 401) throw new Error("not signed in");
    const t = r.headers.get("rbx-authentication-ticket");
    if (!t) throw new Error("no ticket in the answer (" + r.status + ")");
    return t;
  }
  throw new Error("ticket request refused");
})()"#;

/// Friends of the logged-in user who are in a game right now.
pub const FRIENDS_JS: &str = r#"(async () => {
  const meRes = await fetch("https://users.roblox.com/v1/users/authenticated", { credentials: "include" });
  if (!meRes.ok) throw new Error("not signed in");
  const me = await meRes.json();
  let token = "";
  async function post(url, body) {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(url, { method: "POST", credentials: "include",
        headers: { "content-type": "application/json", "x-csrf-token": token }, body: JSON.stringify(body) });
      if (r.status === 403 && r.headers.get("x-csrf-token")) { token = r.headers.get("x-csrf-token"); continue; }
      if (!r.ok) throw new Error(new URL(url).hostname + " " + r.status);
      return r.json();
    }
    throw new Error("request refused");
  }
  const fr = await fetch(`https://friends.roblox.com/v1/users/${me.id}/friends`, { credentials: "include" });
  if (!fr.ok) throw new Error("friends " + fr.status);
  const ids = ((await fr.json()).data || []).map((f) => f.id);
  const inGame = [];
  for (let i = 0; i < ids.length; i += 50) {
    const p = await post("https://presence.roblox.com/v1/presence/users", { userIds: ids.slice(i, i + 50) });
    for (const u of p.userPresences || [])
      if (u.userPresenceType === 2)
        inGame.push({ userId: u.userId, placeId: u.placeId || null, rootPlaceId: u.rootPlaceId || null,
          jobId: u.gameId || null, game: u.lastLocation || "" });
  }
  if (inGame.length) {
    const n = await post("https://users.roblox.com/v1/users", { userIds: inGame.map((x) => x.userId), excludeBannedUsers: false });
    const byId = {};
    for (const u of n.data || []) byId[u.id] = u;
    for (const x of inGame) { x.name = byId[x.userId]?.name || ""; x.displayName = byId[x.userId]?.displayName || x.name; }
  }
  return inGame;
})()"#;

async fn eval_once(w: &Webview, js: String) -> Result<String, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    w.eval_with_callback(js, move |res| {
        if let Some(t) = tx.lock().unwrap().take() {
            let _ = t.send(res);
        }
    })
    .map_err(|e| e.to_string())?;
    tokio::time::timeout(Duration::from_secs(5), rx)
        .await
        .map_err(|_| "page did not answer".to_string())?
        .map_err(|_| "page closed".to_string())
}

/// Evaluate a Promise-returning expression in the page and return its value.
pub async fn eval_promise(w: &Webview, expr: &str, timeout: Duration) -> Result<Value, String> {
    let key = format!("__irish{}", SEQ.fetch_add(1, Ordering::Relaxed));
    let start = format!(
        "window.{key}=null;Promise.resolve().then(()=>({expr})).then(\
         v=>{{window.{key}={{ok:true,v:v===undefined?null:v}}}},\
         e=>{{window.{key}={{ok:false,v:String((e&&e.message)||e)}}}});0"
    );
    eval_once(w, start).await?;

    let deadline = tokio::time::Instant::now() + timeout;
    let result = loop {
        tokio::time::sleep(Duration::from_millis(200)).await;
        let raw = eval_once(w, format!("JSON.stringify(window.{key})")).await.unwrap_or_default();
        // WebView2 returns the JSON of the JS value: here a JSON string, or null.
        if let Ok(Value::String(inner)) = serde_json::from_str::<Value>(&raw) {
            if let Ok(Value::Object(o)) = serde_json::from_str::<Value>(&inner) {
                let v = o.get("v").cloned().unwrap_or(Value::Null);
                break if o.get("ok") == Some(&Value::Bool(true)) {
                    Ok(v)
                } else {
                    Err(v.as_str().unwrap_or("script failed").to_string())
                };
            }
        }
        if tokio::time::Instant::now() > deadline {
            break Err("timed out".to_string());
        }
    };
    let _ = w.eval(format!("delete window.{key}"));
    result
}

/// Logged-in identity, or `None` (logged out, still loading, or not roblox.com).
pub async fn identity(w: &Webview) -> Option<crate::accounts::Identity> {
    let v = eval_promise(w, IDENTITY_JS, Duration::from_secs(8)).await.ok()?;
    let who: crate::accounts::Identity = serde_json::from_value(v).ok()?;
    (who.id > 0).then_some(who)
}
