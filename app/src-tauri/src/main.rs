//! Irish: one window. The app's own UI is the `main` webview; each Roblox
//! account is a child webview (its own login folder) laid over the UI's
//! content area and shown or hidden like a tab.
//!
//! Every command that creates or changes webviews is `async`: on Windows,
//! doing that from a synchronous command deadlocks the event loop.

// No console window behind the app in release builds (the installer).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod accounts;
mod desk;
mod launcher;
mod memory;
mod monitor;
mod multi;
mod taskbar;
mod transfer;
mod webjs;

use accounts::{Account, Store};
use rbx_core::clients;
use rbx_core::games::{self, GameInfo};
use multi::{MultiConfig, Route};
use rbx_core::instance::{running_clients, Holder, LockReport, LockState, Method};
use rbx_core::player::{self, LauncherInfo};
use rbx_core::launch;
use rbx_core::servers::{self, ServerCheck, ServerError, ServerPage};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Webview, WebviewUrl};

const ACCOUNT_PREFIX: &str = "acct-";
const OLD_IDENTIFIER: &str = "dev.hanazono.rbxhub.spike";
const HOME_URL: &str = "https://www.roblox.com/home";
const LOGIN_URL: &str = "https://www.roblox.com/login";

struct AppState {
    /// Owns the multi-instance lock on its own thread for the whole app.
    holder: Holder,
    multi: Mutex<MultiConfig>,
    multi_path: std::path::PathBuf,
    http: rbx_core::reqwest::Client,
    view: Mutex<ViewState>,
    clients: Mutex<ClientOwners>,
    /// When each account page was last used (see memory.rs).
    last_used: Mutex<HashMap<String, std::time::Instant>>,
    /// Live previews shown on the Clients page: pid → DWM thumbnail id.
    thumbs: Mutex<HashMap<u32, isize>>,
    /// Clients moved off-screen, with where they were.
    parked: Mutex<HashMap<u32, clients::Rect>>,
    /// Client watchdog, telemetry and the UI's preferences for both.
    monitor: std::sync::Arc<Mutex<monitor::Monitor>>,
    /// For the game pull tab on account pages: saved place ids, accent colour.
    overlay: Mutex<(Vec<u64>, String)>,
    /// Global hotkeys as last set from Settings (see desk.rs).
    hotkeys: Mutex<desk::Hotkeys>,
    /// Quit was chosen from the tray: let the window close for real.
    quitting: std::sync::atomic::AtomicBool,
    /// Close-button presses sent to the UI, and the last one it answered.
    close_asked: std::sync::atomic::AtomicU64,
    close_seen: std::sync::atomic::AtomicU64,
}

fn touch(app: &AppHandle, id: &str) {
    app.state::<AppState>()
        .last_used
        .lock()
        .unwrap()
        .insert(id.to_string(), std::time::Instant::now());
}

/// How many account pages stay loaded: the setting, or what this PC's
/// memory allows.
fn page_limit(app: &AppHandle) -> u32 {
    let m = app.state::<AppState>().monitor.clone();
    let m = m.lock().unwrap();
    if m.prefs.keep_loaded > 0 {
        return m.prefs.keep_loaded.max(2);
    }
    m.system()
        .map(|s| monitor::auto_page_limit(s.total_mem_mb, s.available_mem_mb))
        .unwrap_or(3)
}

/// Keep the most recently used account pages loaded, so switching between
/// them doesn't reload, and close the rest. Pages unused for 30 minutes
/// close too. The page on screen and sign-ins in progress always stay.
fn start_idle_closer(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            sleep_ms(15_000).await;
            let state = app.state::<AppState>();
            let store = app.state::<Store>();
            let visible = state.view.lock().unwrap().visible.clone();
            let limit = page_limit(&app) as usize;
            let now = std::time::Instant::now();
            let mut pages: Vec<(Option<std::time::Instant>, String, Webview)> = vec![];
            for (label, w) in app.webviews() {
                let Some(id) = label.strip_prefix(ACCOUNT_PREFIX) else { continue };
                if visible.as_deref() == Some(id) {
                    touch(&app, id);
                    continue;
                }
                // A sign-in in progress isn't a saved account yet: leave it.
                if store.get(id).is_none() {
                    continue;
                }
                // No time recorded counts as unused for good. (Never subtract
                // from an Instant: on Windows it counts from boot and panics
                // below zero, which used to poison this lock.)
                let last = state.last_used.lock().unwrap().get(id).copied();
                pages.push((last, id.to_string(), w));
            }
            // Newest first (no time = oldest); the visible page takes one slot.
            pages.sort_by(|a, b| b.0.cmp(&a.0));
            let room = limit.saturating_sub(visible.is_some() as usize);
            for (i, (last, id, w)) in pages.into_iter().enumerate() {
                let stale = last.map_or(true, |t| now.duration_since(t) > memory::IDLE_CLOSE);
                if i >= room || stale {
                    let _ = w.close();
                    state.last_used.lock().unwrap().remove(&id);
                }
            }
        }
    });
}

/// Which account each running client belongs to. A client is matched to
/// the launch that happened just before its process started.
#[derive(Default)]
struct ClientOwners {
    /// (account id, unix seconds) launches not matched to a process yet.
    pending: Vec<(String, u64)>,
    by_pid: HashMap<u32, String>,
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClientInfo {
    pid: u32,
    account_id: Option<String>,
    started_at: u64,
    memory_mb: u64,
    /// "open", "minimized" or "none" (no window yet)
    window: &'static str,
    parked: bool,
    /// What its log and input clock say (see monitor.rs).
    watch: Option<monitor::ClientStatus>,
}

#[derive(Default)]
struct ViewState {
    /// Area of the UI where the active account tab is drawn (CSS pixels).
    bounds: Option<Bounds>,
    /// Account whose tab is showing, if any.
    visible: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize)]
struct Status {
    lock: LockReport,
    clients: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MultiInfo {
    lock: LockReport,
    config: MultiConfig,
    launcher: LauncherInfo,
    clients: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FriendInGame {
    user_id: u64,
    #[serde(default)]
    name: String,
    #[serde(default)]
    display_name: String,
    place_id: Option<u64>,
    root_place_id: Option<u64>,
    job_id: Option<String>,
    #[serde(default)]
    game: String,
}

/// Commands may only come from the app's own UI, never from an account tab.
fn require_main(webview: &Webview) -> Result<(), String> {
    if webview.label() == "main" {
        Ok(())
    } else {
        Err("not allowed from this view".into())
    }
}

fn label_for(id: &str) -> String {
    format!("{ACCOUNT_PREFIX}{id}")
}

fn check_id(id: &str) -> Result<(), String> {
    if launch::is_valid_account_name(id) {
        Ok(())
    } else {
        Err("bad account id".into())
    }
}

async fn sleep_ms(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}

/// Logins saved by the spike build live under its old identifier. Move
/// them once so nobody has to log in again after the rename.
fn migrate_old_profiles(app: &AppHandle) {
    let Ok(new_root) = app.path().app_local_data_dir() else { return };
    let Some(parent) = new_root.parent() else { return };
    let old = parent.join(OLD_IDENTIFIER).join("profiles");
    let new = new_root.join("profiles");
    if old.is_dir() && !new.exists() {
        let _ = std::fs::create_dir_all(&new_root);
        let _ = std::fs::rename(&old, &new);
    }
}

fn apply_bounds(w: &Webview, b: Bounds) -> tauri::Result<()> {
    w.set_position(LogicalPosition::new(b.x, b.y))?;
    w.set_size(LogicalSize::new(b.width.max(1.0), b.height.max(1.0)))
}

const OVERLAY_JS: &str = include_str!("overlay.js");

/// The pull tab script with the saved games and accent colour filled in.
fn overlay_script(saved: &[u64], accent: &str) -> String {
    let ok = accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit());
    let accent = if ok { accent } else { "#e5484d" };
    let saved = serde_json::to_string(saved).unwrap_or_else(|_| "[]".into());
    OVERLAY_JS.replace("\"__ACCENT__\"", &format!("\"{accent}\"")).replace("__SAVED__", &saved)
}

/// A pull tab button press: `https://www.roblox.com/__irish/<action>?place=…&name=…`.
fn overlay_action(url: &tauri::Url) -> Option<(String, u64, String)> {
    if url.scheme() != "https" || url.host_str() != Some("www.roblox.com") {
        return None;
    }
    let action = url.path().strip_prefix("/__irish/")?;
    if action != "servers" && action != "save" {
        return None;
    }
    let mut place = None;
    let mut name = String::new();
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "place" => place = v.parse::<u64>().ok().filter(|p| *p > 0),
            "name" => name = v.chars().take(120).collect(),
            _ => {}
        }
    }
    Some((action.to_string(), place?, name))
}

/// Return the account's webview, creating it (hidden) if needed.
/// The bool is true when it was created by this call.
fn ensure_view(app: &AppHandle, id: &str, start: &str) -> Result<(Webview, bool), String> {
    let label = label_for(id);
    touch(app, id);
    if let Some(w) = app.get_webview(&label) {
        return Ok((w, false));
    }
    let store = app.state::<Store>();
    let window = app.get_window("main").ok_or("main window missing")?;
    let url = start.parse().map_err(|_| "bad URL")?;
    let emit_app = app.clone();
    let account = id.to_string();
    // The page the tab is on: launch links are only followed from roblox.com.
    let page = std::sync::Arc::new(Mutex::new(String::new()));

    let script = {
        let o = app.state::<AppState>().overlay.lock().unwrap().clone();
        overlay_script(&o.0, &o.1)
    };
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .data_directory(store.profiles.join(id))
        .initialization_script(script)
        .on_navigation(move |url| {
            // The game pull tab's buttons (overlay.js): act, and go nowhere.
            if let Some((action, place, name)) = overlay_action(url) {
                let _ = emit_app.emit_to("main", "account-action", (account.clone(), action, place, name));
                return false;
            }
            if launch::is_player_uri(url.scheme()) {
                // Hand the launch URI to Windows. Never log or store it:
                // it carries a short-lived login ticket.
                let from = page.lock().unwrap().clone();
                let r = if launcher::is_roblox_origin(&from) {
                    launch_uri(&emit_app, &account, url.as_str())
                } else {
                    Err("Roblox launch links are only followed from roblox.com pages.".into())
                };
                if let Err(e) = r {
                    let _ = emit_app.emit_to("main", "launch-failed", (account.clone(), e));
                }
                return false;
            }
            if matches!(url.scheme(), "https" | "http") {
                *page.lock().unwrap() = url.as_str().to_string();
            }
            true
        });

    let w = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|e| e.to_string())?;
    w.hide().map_err(|e| e.to_string())?;
    memory::set_low_memory(&w, true);
    let zoom = app.state::<AppState>().monitor.lock().unwrap().prefs.account_zoom;
    let _ = w.set_zoom(zoom);

    // Roblox often launches from a frame, which shows WebView2's own
    // "open this app?" prompt instead of a navigation: answer it here.
    let emit_app = app.clone();
    let account = id.to_string();
    launcher::install(&w, move |uri| {
        // roblox:// links carry no login, so the Roblox app would join as
        // whoever it's logged into. Re-launch them with this account's ticket.
        if let Some((place, job)) = launch::parse_app_link(&uri) {
            let app = emit_app.clone();
            let account = account.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = launch_as(&app, &account, place, job.as_deref()).await {
                    let _ = app.emit_to("main", "launch-failed", (account, e));
                }
            });
            return;
        }
        if let Err(e) = launch_uri(&emit_app, &account, &uri) {
            let _ = emit_app.emit_to("main", "launch-failed", (account.clone(), e));
        }
    });
    Ok((w, true))
}

/// The account's roblox.com page, loaded and ready for scripts. Created
/// hidden if needed and kept open, so later requests are instant.
async fn ready_view(app: &AppHandle, id: &str) -> Result<Webview, String> {
    let (w, created) = ensure_view(app, id, HOME_URL)?;
    if created {
        for _ in 0..20 {
            sleep_ms(700).await;
            let ready = webjs::eval_promise(
                &w,
                "document.readyState === 'complete' && /(^|\\.)roblox\\.com$/.test(location.hostname)",
                Duration::from_secs(3),
            )
            .await;
            if matches!(ready, Ok(serde_json::Value::Bool(true))) {
                return Ok(w);
            }
        }
        return Err("roblox.com did not load in time".into());
    }
    Ok(w)
}

/// One server-list page. With `via`, the request is made by that account's
/// roblox.com page (logged in, like the site's own Servers tab), which
/// Roblox limits far less than anonymous requests. Without it, direct.
async fn fetch_servers(app: &AppHandle, via: Option<&str>, url: &str) -> Result<ServerPage, ServerError> {
    let Some(id) = via else {
        return servers::fetch_page_direct(&app.state::<AppState>().http, url).await;
    };
    servers::before_request().await?;
    let w = ready_view(app, id).await.map_err(ServerError::Other)?;
    let js = format!(
        "(async () => {{ const r = await fetch({}, {{ credentials: 'include' }}); \
         return {{ status: r.status, retryAfter: r.headers.get('retry-after'), body: await r.text() }}; }})()",
        serde_json::to_string(url).unwrap_or_default()
    );
    let v = webjs::eval_promise(&w, &js, Duration::from_secs(20))
        .await
        .map_err(ServerError::Other)?;
    let status = v.get("status").and_then(|x| x.as_u64()).unwrap_or(0) as u16;
    let retry = v.get("retryAfter").and_then(|x| x.as_str());
    let body = v.get("body").and_then(|x| x.as_str()).unwrap_or("");
    servers::page_from_response(status, retry, body)
}

/// Accept `via` only for a saved, signed-in account.
fn via_account(store: &Store, via: Option<String>) -> Option<String> {
    let id = via?;
    let acc = store.get(&id)?;
    acc.user_id.map(|_| acc.id)
}

/// One-time login ticket for this account. First from its roblox.com page;
/// if the browser blocks that cross-site request, from a short-lived hidden
/// page on auth.roblox.com that shares the same login (same-site, no check).
async fn get_ticket(app: &AppHandle, id: &str) -> Result<String, String> {
    let w = ready_view(app, id).await?;
    let first = webjs::eval_promise(&w, webjs::TICKET_JS, Duration::from_secs(15)).await;
    match first {
        Ok(v) => return v.as_str().filter(|t| launch::is_ticket(t)).map(str::to_string).ok_or_else(|| "unexpected ticket".into()),
        Err(e) if e.contains("not signed in") => return Err(e),
        Err(_) => {}
    }

    let label = format!("auth-{id}");
    if let Some(old) = app.get_webview(&label) {
        let _ = old.close();
    }
    let window = app.get_window("main").ok_or("main window missing")?;
    let builder = WebviewBuilder::new(
        &label,
        WebviewUrl::External("https://auth.roblox.com/v1/metadata".parse().unwrap()),
    )
    .data_directory(app.state::<Store>().profiles.join(id));
    let helper = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|e| e.to_string())?;
    let _ = helper.hide();

    let result = async {
        for _ in 0..20 {
            sleep_ms(500).await;
            let ready = webjs::eval_promise(
                &helper,
                "document.readyState === 'complete' && location.origin === 'https://auth.roblox.com'",
                Duration::from_secs(3),
            )
            .await;
            if matches!(ready, Ok(serde_json::Value::Bool(true))) {
                let v = webjs::eval_promise(&helper, webjs::TICKET_JS, Duration::from_secs(15)).await?;
                return v.as_str().filter(|t| launch::is_ticket(t)).map(str::to_string).ok_or_else(|| "unexpected ticket".to_string());
            }
        }
        Err("auth.roblox.com did not load".to_string())
    }
    .await;
    let _ = helper.close();
    result
}

/// Start Roblox as this account: get a one-time login ticket from its own
/// roblox.com page and open the ticketed launch link. Never logs the link.
async fn launch_as(app: &AppHandle, id: &str, place_id: u64, job_id: Option<&str>) -> Result<(), String> {
    if let Some(job) = job_id {
        if !launch::is_job_id(job) {
            return Err("bad Job ID".into());
        }
    }
    lock_allows_launch(app)?;
    let ticket = get_ticket(app, id).await.map_err(|e| format!("couldn't get a login ticket: {e}"))?;
    let ticket = ticket.as_str();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tracker = 100_000_000_000 + (now as u64 % 899_999_999_999);
    let uri = launch::player_uri(ticket, place_id, job_id, tracker, now);
    launch_uri(app, id, &uri)
}

/// Without the lock a second client hands its join to the running one,
/// which would put the wrong account in the server. Stop before that.
fn lock_allows_launch(app: &AppHandle) -> Result<(), String> {
    let lock = app.state::<AppState>().holder.report();
    if matches!(lock.state, LockState::Waiting | LockState::Failed) && running_clients() > 0 {
        return Err(format!(
            "{} A Roblox client is already running, so a second one would close itself. Close every Roblox client first.",
            lock.detail
        ));
    }
    Ok(())
}

/// Start Roblox with a `roblox-player:` link for this account, then watch
/// that a client really appears. Never log or store the link: it carries a
/// short-lived login ticket.
fn launch_uri(app: &AppHandle, id: &str, uri: &str) -> Result<(), String> {
    lock_allows_launch(app)?;
    let state = app.state::<AppState>();
    let before: Vec<u32> = clients::list_processes().iter().map(|c| c.pid).collect();
    let route = state.multi.lock().unwrap().route;
    let result = start_client(route, uri);
    let ok = result.is_ok();
    if ok {
        let t = unix_now();
        state.clients.lock().unwrap().pending.push((id.to_string(), t));
        watch_launch(app.clone(), id.to_string(), t, before);
    }
    let _ = app.emit_to("main", "launched", (id.to_string(), ok));
    result
}

/// Open the link the chosen way: through the launcher, or by starting the
/// client directly.
fn start_client(route: Route, uri: &str) -> Result<(), String> {
    let direct = || -> Result<(), String> {
        let info = player::detect();
        let client = info.client.ok_or("Couldn't find RobloxPlayerBeta.exe in the Roblox, Bloxstrap or Fishstrap folders.")?;
        player::launch_direct(std::path::Path::new(&client), uri)
            .map(|_| ())
            .map_err(|e| format!("Couldn't start {client}: {e}"))
    };
    match route {
        Route::Direct => direct(),
        Route::Launcher => open::that_detached(uri).map_err(|_| "Windows could not open Roblox".to_string()),
        Route::Auto => open::that_detached(uri).or_else(|_| direct()),
    }
}

fn multi_log(app: &AppHandle, id: &str, text: String, level: &str) {
    let _ = app.emit_to("main", "multi-log", (id.to_string(), text, level.to_string()));
}

/// Forget a launch that will never be matched, so it can't claim a client
/// that a later launch (another account) starts.
fn drop_pending(app: &AppHandle, id: &str, t: u64) {
    app.state::<AppState>().clients.lock().unwrap().pending.retain(|(a, x)| !(a == id && *x == t));
}

/// Watch a launch for 40 s. The first client to start after it (not
/// claimed by another launch) is this account's once it shows a window.
/// If the new client closes itself before it ever shows a window while
/// others are running, the lock didn't stop Roblox's single-instance check:
/// note it, and in Auto move to the next method.
fn watch_launch(app: AppHandle, id: String, t: u64, before: Vec<u32>) {
    tauri::async_runtime::spawn(async move {
        // pid → did it ever show a window
        let mut seen: HashMap<u32, bool> = HashMap::new();
        for _ in 0..40 {
            sleep_ms(1000).await;
            let procs = clients::list_processes();
            let now: Vec<u32> = procs.iter().map(|c| c.pid).collect();
            for &pid in now.iter().filter(|p| !before.contains(p)) {
                let shown = clients::window_state(pid) != clients::WindowState::None;
                *seen.entry(pid).or_default() |= shown;
            }
            // Ours is the earliest new client nobody has claimed yet; wait
            // for its window rather than take a later one that's faster.
            let state = app.state::<AppState>();
            let mut owners = state.clients.lock().unwrap();
            let ours = procs
                .iter()
                .filter(|p| !before.contains(&p.pid) && !owners.by_pid.contains_key(&p.pid))
                .min_by_key(|p| (p.started_at, p.pid))
                .map(|p| p.pid);
            if let Some(pid) = ours.filter(|p| seen.get(p) == Some(&true)) {
                owners.by_pid.insert(pid, id.clone());
                owners.pending.retain(|(a, x)| !(*a == id && *x == t));
                return;
            }
            // list_clients already matched our client to this account.
            if now.iter().any(|p| seen.get(p) == Some(&true) && owners.by_pid.get(p) == Some(&id)) {
                return;
            }
        }
        let alive: Vec<u32> = clients::list_processes().iter().map(|c| c.pid).collect();
        if seen.keys().any(|p| alive.contains(p)) {
            return; // still starting (slow PC or an update); list_clients matches it later
        }
        drop_pending(&app, &id, t);
        let state = app.state::<AppState>();
        let route = state.multi.lock().unwrap().route;
        if seen.is_empty() {
            let hint = if route == Route::Direct {
                "Roblox may need an update: open it once normally."
            } else {
                "If this keeps happening, set Settings → Multi-instance → Start Roblox to Direct."
            };
            multi_log(&app, &id, format!("No Roblox client appeared within 40 s. {hint}"), "error");
            return;
        }
        if seen.values().any(|w| *w) {
            multi_log(
                &app,
                &id,
                "The new client opened and closed. That's usually a login or join error, not the multi-instance lock.".into(),
                "error",
            );
            return;
        }
        let others_running = alive.iter().any(|p| before.contains(p));
        if !others_running {
            multi_log(&app, &id, "The new client closed before it opened a window.".into(), "error");
            return;
        }
        lock_failed(&app, &id);
    });
}

fn lock_failed(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    let report = state.holder.report();
    let text = match (report.state, report.method) {
        (LockState::Held, Some(m)) => {
            let mut cfg = state.multi.lock().unwrap();
            if cfg.method.is_none() {
                cfg.demote(m);
                cfg.save(&state.multi_path);
                let order = cfg.order();
                let next = order.first().copied().unwrap_or(m);
                state.holder.set_order(order);
                format!(
                    "Roblox closed the new client before it opened: the {} lock didn't stop its single-instance check. \
                     Irish switches to {} once every Roblox client is closed.",
                    m.label(),
                    next.label()
                )
            } else {
                format!(
                    "Roblox closed the new client before it opened: the {} lock didn't stop its single-instance check. \
                     Try another method in Settings → Multi-instance, or set it to Auto.",
                    m.label()
                )
            }
        }
        (LockState::Elsewhere, _) => "Roblox closed the new client before it opened. Another program owns the lock and it \
             didn't work: close it (Fishstrap or Bloxstrap with multi-instance on, MultiBloxy…) so Irish can hold the lock."
            .into(),
        _ => format!("Roblox closed the new client before it opened. {}", report.detail),
    };
    multi_log(app, id, text, "error");
}

fn close_view(app: &AppHandle, state: &AppState, id: &str) {
    {
        let mut v = state.view.lock().unwrap();
        if v.visible.as_deref() == Some(id) {
            v.visible = None;
        }
    }
    if let Some(w) = app.get_webview(&label_for(id)) {
        let _ = w.close();
    }
}

/// Delete a profile folder. WebView2 can hold files briefly after closing.
async fn delete_profile(app: &AppHandle, id: &str) -> Result<(), String> {
    let dir = app.state::<Store>().profiles.join(id);
    for _ in 0..15 {
        match std::fs::remove_dir_all(&dir) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(_) => sleep_ms(400).await,
        }
    }
    Err("Could not delete the saved login yet. Close Irish and try again.".into())
}

// ---------------------------------------------------------------- status

#[tauri::command]
async fn status(webview: Webview, state: State<'_, AppState>) -> Result<Status, String> {
    require_main(&webview)?;
    Ok(Status { lock: state.holder.report(), clients: running_clients() })
}

#[tauri::command]
async fn multi_info(webview: Webview, state: State<'_, AppState>) -> Result<MultiInfo, String> {
    require_main(&webview)?;
    Ok(MultiInfo {
        lock: state.holder.report(),
        config: state.multi.lock().unwrap().clone(),
        launcher: player::detect(),
        clients: running_clients(),
    })
}

/// `method`: a fixed method, or null for Auto.
#[tauri::command]
async fn set_multi(
    webview: Webview,
    state: State<'_, AppState>,
    method: Option<Method>,
    route: Route,
    reset_failed: Option<bool>,
) -> Result<(), String> {
    require_main(&webview)?;
    let order = {
        let mut cfg = state.multi.lock().unwrap();
        cfg.method = method;
        cfg.route = route;
        if reset_failed == Some(true) {
            cfg.demoted.clear();
        }
        cfg.save(&state.multi_path);
        cfg.order()
    };
    state.holder.set_order(order);
    state.holder.retry();
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Analytics {
    samples: Vec<monitor::Sample>,
    games: Vec<monitor::GameStat>,
    system: Option<monitor::SystemInfo>,
    pages_loaded: usize,
    page_limit: u32,
    auto_page_limit: u32,
}

/// Telemetry for the Analytics tab: samples newer than `since` (unix ms).
#[tauri::command]
async fn analytics(webview: Webview, app: AppHandle, state: State<'_, AppState>, since: u64) -> Result<Analytics, String> {
    require_main(&webview)?;
    let pages_loaded = app.webviews().keys().filter(|l| l.starts_with(ACCOUNT_PREFIX)).count();
    let page_limit = page_limit(&app);
    let m = state.monitor.lock().unwrap();
    let auto_page_limit = m
        .system()
        .map(|s| monitor::auto_page_limit(s.total_mem_mb, s.available_mem_mb))
        .unwrap_or(3);
    Ok(Analytics {
        samples: m.samples_since(since),
        games: m.games(),
        system: m.system(),
        pages_loaded,
        page_limit,
        auto_page_limit,
    })
}

/// Settings the Rust side needs: account page zoom, pages kept loaded, and
/// what to do with idle, kicked or disconnected clients.
#[tauri::command]
async fn set_prefs(webview: Webview, app: AppHandle, state: State<'_, AppState>, prefs: monitor::Prefs) -> Result<(), String> {
    require_main(&webview)?;
    let zoom = prefs.account_zoom.clamp(0.25, 2.0);
    state.monitor.lock().unwrap().prefs = monitor::Prefs { account_zoom: zoom, ..prefs };
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) {
            let _ = w.set_zoom(zoom);
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- accounts

#[tauri::command]
async fn list_accounts(webview: Webview, store: State<'_, Store>) -> Result<Vec<Account>, String> {
    require_main(&webview)?;
    Ok(store.list())
}

/// Start adding an account: a fresh profile with roblox.com's login page.
/// The UI shows it as a tab. When a login is detected the account is saved,
/// the tab closes and `account-added` fires. Closing the tab first cancels.
#[tauri::command]
async fn begin_sign_in(webview: Webview, app: AppHandle, store: State<'_, Store>) -> Result<String, String> {
    require_main(&webview)?;
    let id = store.new_pending()?;
    ensure_view(&app, &id, LOGIN_URL)?;

    let app2 = app.clone();
    let id2 = id.clone();
    tauri::async_runtime::spawn(async move {
        let label = label_for(&id2);
        let deadline = tokio::time::Instant::now() + Duration::from_secs(30 * 60);
        loop {
            sleep_ms(1500).await;
            let Some(w) = app2.get_webview(&label) else { return }; // cancelled
            if tokio::time::Instant::now() > deadline {
                return;
            }
            let Some(who) = webjs::identity(&w).await else { continue };

            let state = app2.state::<AppState>();
            let store = app2.state::<Store>();
            if let Some(existing) = store.find_user(who.id) {
                close_view(&app2, &state, &id2);
                let _ = delete_profile(&app2, &id2).await;
                let _ = app2.emit_to("main", "account-duplicate", (id2.clone(), existing));
                return;
            }
            match store.set_identity(&id2, &who) {
                Ok(acc) => {
                    // Give WebView2 a moment to write the new login to disk.
                    sleep_ms(800).await;
                    close_view(&app2, &state, &id2);
                    let _ = app2.emit_to("main", "account-added", (id2.clone(), acc));
                }
                Err(e) => {
                    let _ = app2.emit_to("main", "account-error", (id2.clone(), e));
                }
            }
            return;
        }
    });
    Ok(id)
}

/// The user closed the sign-in tab before logging in: discard it.
#[tauri::command]
async fn cancel_sign_in(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    id: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    if store.get(&id).is_some() {
        return Ok(()); // already finished signing in
    }
    close_view(&app, &state, &id);
    delete_profile(&app, &id).await
}

/// Close the account's tab and delete its saved login.
#[tauri::command]
async fn remove_account(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    id: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    close_view(&app, &state, &id);
    // Marked first: if WebView2 still holds files and the folder can't go
    // yet, it isn't read back as an account; Irish deletes it next start.
    store.mark_removed(&id);
    store.forget(&id)?;
    delete_profile(&app, &id).await
}

/// Find out who an older profile (saved before names were tracked) is.
#[tauri::command]
async fn refresh_identity(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    id: String,
) -> Result<Option<Account>, String> {
    require_main(&webview)?;
    check_id(&id)?;
    let (w, created) = ensure_view(&app, &id, HOME_URL)?;
    let mut found = None;
    for _ in 0..12 {
        if let Some(who) = webjs::identity(&w).await {
            found = Some(store.set_identity(&id, &who)?);
            break;
        }
        sleep_ms(1500).await;
    }
    if created {
        close_view(&app, &state, &id);
    }
    Ok(found)
}

// ---------------------------------------------------------------- export / import

fn save_cookie(c: &tauri::webview::Cookie<'static>) -> transfer::SavedCookie {
    transfer::SavedCookie {
        name: c.name().to_string(),
        value: c.value().to_string(),
        domain: c.domain().map(str::to_string),
        path: c.path().map(str::to_string),
        expires: c.expires_datetime().map(|t| t.unix_timestamp()),
        secure: c.secure().unwrap_or(true),
        http_only: c.http_only().unwrap_or(true),
    }
}

fn restore_cookie(s: &transfer::SavedCookie) -> tauri::webview::Cookie<'static> {
    let mut b = cookie::Cookie::build((s.name.clone(), s.value.clone()))
        .domain(s.domain.clone().unwrap_or_else(|| ".roblox.com".into()))
        .path(s.path.clone().unwrap_or_else(|| "/".into()))
        .secure(s.secure)
        .http_only(s.http_only);
    if let Some(t) = s.expires.and_then(|t| cookie::time::OffsetDateTime::from_unix_timestamp(t).ok()) {
        b = b.expires(t);
    }
    b.build()
}

/// Wait for a roblox.com page to say who is signed in.
async fn wait_identity(w: &Webview, tries: u32) -> Option<accounts::Identity> {
    for _ in 0..tries {
        if let Some(who) = webjs::identity(w).await {
            return Some(who);
        }
        sleep_ms(1500).await;
    }
    None
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportResult {
    path: String,
    exported: usize,
    /// (account name, why it was left out)
    skipped: Vec<(String, String)>,
}

/// Write the chosen accounts' roblox.com logins to a password-encrypted file
/// in Downloads (see transfer.rs).
#[tauri::command]
async fn export_accounts(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    ids: Vec<String>,
    password: String,
    stamp: Option<String>,
) -> Result<ExportResult, String> {
    require_main(&webview)?;
    if password.chars().count() < 8 {
        return Err("Use a password of at least 8 characters.".into());
    }
    let mut accounts = vec![];
    let mut skipped = vec![];
    for id in ids {
        check_id(&id)?;
        let Some(acc) = store.get(&id) else { continue };
        let name = acc.display_name.clone().or(acc.username.clone()).unwrap_or_else(|| id.clone());
        let (w, created) = ensure_view(&app, &id, HOME_URL)?;
        let who = wait_identity(&w, 10).await;
        let cookies = match who {
            Some(_) => {
                let w2 = w.clone();
                let url: tauri::Url = "https://www.roblox.com/".parse().unwrap();
                // Reading cookies waits on the UI thread: never do it on this one.
                tauri::async_runtime::spawn_blocking(move || w2.cookies_for_url(url))
                    .await
                    .map_err(|e| e.to_string())?
                    .map_err(|e| e.to_string())?
            }
            None => vec![],
        };
        if created {
            close_view(&app, &state, &id);
        }
        let saved: Vec<transfer::SavedCookie> = cookies.iter().map(save_cookie).collect();
        let Some(who) = who.filter(|_| saved.iter().any(|c| c.name == ".ROBLOSECURITY")) else {
            skipped.push((name, "not signed in right now".into()));
            continue;
        };
        accounts.push(transfer::ExportedAccount {
            user_id: who.id,
            username: who.name.clone(),
            display_name: if who.display_name.is_empty() { who.name.clone() } else { who.display_name.clone() },
            color: acc.color.clone(),
            cookies: saved,
        });
    }
    if accounts.is_empty() {
        return Err("None of these accounts is signed in right now, so there's nothing to export.".into());
    }
    let now = std::time::SystemTime::now();
    let payload = transfer::Payload {
        exported_at: now.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
        accounts,
    };
    let exported = payload.accounts.len();
    // Argon2 takes a moment of CPU: not on the async runtime's threads.
    let file = tauri::async_runtime::spawn_blocking(move || transfer::seal(&payload, &password))
        .await
        .map_err(|e| e.to_string())??;
    let dir = app.path().download_dir().or_else(|_| app.path().document_dir()).map_err(|e| e.to_string())?;
    let mut n = 1;
    let path = loop {
        let p = dir.join(transfer::file_name(stamp.as_deref(), now, n));
        if !p.exists() || n >= 99 {
            break p;
        }
        n += 1;
    };
    std::fs::write(&path, file).map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(ExportResult { path: path.display().to_string(), exported, skipped })
}

/// Show an exported file in Explorer.
#[tauri::command]
async fn reveal_export(webview: Webview, path: String) -> Result<(), String> {
    require_main(&webview)?;
    let p = std::path::PathBuf::from(&path);
    if p.extension().and_then(|e| e.to_str()) != Some(transfer::EXTENSION) {
        return Err("not an Irish export".into());
    }
    let dir = p.parent().ok_or("no folder")?;
    open::that_detached(dir).map_err(|e| e.to_string())
}

/// How many accounts a file holds (no password needed).
#[tauri::command]
async fn peek_accounts_file(webview: Webview, content: String) -> Result<usize, String> {
    require_main(&webview)?;
    transfer::peek(&content)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportResult {
    added: Vec<Account>,
    skipped: Vec<(String, String)>,
}

/// Put each account from an export file into a new profile, then check with
/// roblox.com that it's really signed in before keeping it.
#[tauri::command]
async fn import_accounts(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    content: String,
    password: String,
) -> Result<ImportResult, String> {
    require_main(&webview)?;
    let payload = tauri::async_runtime::spawn_blocking(move || transfer::open(&content, &password))
        .await
        .map_err(|e| e.to_string())??;
    let mut added = vec![];
    let mut skipped = vec![];
    let total = payload.accounts.len();
    for (i, a) in payload.accounts.into_iter().enumerate() {
        let name = a.display_name.clone();
        let _ = app.emit_to("main", "import-progress", (i + 1, total, name.clone()));
        if store.find_user(a.user_id).is_some() {
            skipped.push((name, "already in Irish".into()));
            continue;
        }
        let id = store.new_pending()?;
        let (w, _) = ensure_view(&app, &id, "about:blank")?;
        let mut ok = true;
        for c in &a.cookies {
            let w2 = w.clone();
            let cookie = restore_cookie(c);
            let set = tauri::async_runtime::spawn_blocking(move || w2.set_cookie(cookie)).await;
            if !matches!(set, Ok(Ok(()))) {
                ok = false;
            }
        }
        let who = if ok {
            let _ = w.navigate(HOME_URL.parse().unwrap());
            sleep_ms(1500).await;
            wait_identity(&w, 12).await
        } else {
            None
        };
        match who {
            Some(who) if who.id == a.user_id => {
                let acc = store.set_identity(&id, &who)?;
                let _ = store.set_color(&id, &a.color);
                // Let WebView2 write the login to disk before closing.
                sleep_ms(800).await;
                close_view(&app, &state, &id);
                added.push(Account { color: if a.color.len() == 7 { a.color.clone() } else { acc.color.clone() }, ..acc });
            }
            other => {
                close_view(&app, &state, &id);
                let _ = delete_profile(&app, &id).await;
                skipped.push((
                    name,
                    match other {
                        Some(_) => "the file's login belongs to a different user".into(),
                        None if !ok => "Irish couldn't restore its login".into(),
                        None => "Roblox signed this session out (sessions can be tied to the network they came from). Sign it in again".into(),
                    },
                ));
            }
        }
    }
    Ok(ImportResult { added, skipped })
}

// ---------------------------------------------------------------- desktop

/// Hide Irish's window; it keeps running in the tray.
#[tauri::command]
async fn hide_to_tray(webview: Webview, app: AppHandle) -> Result<(), String> {
    require_main(&webview)?;
    let w = app.get_window("main").ok_or("main window missing")?;
    w.hide().map_err(|e| e.to_string())
}

/// The UI got the close-button event (it isn't frozen).
#[tauri::command]
async fn close_seen(webview: Webview, state: State<'_, AppState>) -> Result<(), String> {
    require_main(&webview)?;
    let asked = state.close_asked.load(std::sync::atomic::Ordering::SeqCst);
    state.close_seen.fetch_max(asked, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Quit Irish for real. Roblox clients keep running.
#[tauri::command]
async fn quit_app(webview: Webview, app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    require_main(&webview)?;
    state.quitting.store(true, std::sync::atomic::Ordering::SeqCst);
    app.exit(0);
    Ok(())
}

/// The launch presets to list in the tray menu.
#[tauri::command]
async fn set_tray_presets(webview: Webview, app: AppHandle, presets: Vec<desk::PresetItem>) -> Result<(), String> {
    require_main(&webview)?;
    desk::set_tray_presets(&app, &presets)
}

#[tauri::command]
async fn autostart(webview: Webview) -> Result<bool, String> {
    require_main(&webview)?;
    Ok(desk::autostart_enabled())
}

#[tauri::command]
async fn set_autostart(webview: Webview, on: bool) -> Result<(), String> {
    require_main(&webview)?;
    desk::set_autostart(on)
}

/// Register the global hotkeys; returns the ones that couldn't be.
#[tauri::command]
async fn set_hotkeys(webview: Webview, app: AppHandle, keys: desk::Hotkeys) -> Result<Vec<(String, String)>, String> {
    require_main(&webview)?;
    Ok(desk::set_hotkeys(&app, keys))
}

// ---------------------------------------------------------------- account page

/// Keep the pull tab's "Saved" state and colour in step with Irish.
#[tauri::command]
async fn sync_overlay(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    saved: Vec<u64>,
    accent: String,
) -> Result<(), String> {
    require_main(&webview)?;
    let js = format!(
        "window.__irishOverlay && window.__irishOverlay.setSaved({})",
        serde_json::to_string(&saved).map_err(|e| e.to_string())?
    );
    *state.overlay.lock().unwrap() = (saved, accent);
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) {
            let _ = w.eval(&js);
        }
    }
    Ok(())
}

/// The address the account's page is on (for the toolbar over it).
#[tauri::command]
async fn account_url(webview: Webview, app: AppHandle, id: String) -> Result<Option<String>, String> {
    require_main(&webview)?;
    check_id(&id)?;
    Ok(app.get_webview(&label_for(&id)).and_then(|w| w.url().ok()).map(|u| u.to_string()))
}

/// Back, forward, reload or home on an account page.
#[tauri::command]
async fn account_nav(webview: Webview, app: AppHandle, id: String, action: String) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    let w = app.get_webview(&label_for(&id)).ok_or("That account's page isn't open.")?;
    touch(&app, &id);
    let r = match action.as_str() {
        "back" => w.eval("history.back()"),
        "forward" => w.eval("history.forward()"),
        "reload" => w.reload(),
        "home" => w.navigate(HOME_URL.parse().unwrap()),
        _ => return Err("unknown action".into()),
    };
    r.map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- tabs

#[tauri::command]
async fn show_account(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    let (target, _) = ensure_view(&app, &id, HOME_URL)?;
    let bounds = {
        let mut v = state.view.lock().unwrap();
        v.visible = Some(id.clone());
        v.bounds
    };
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) && label != target.label() {
            let _ = w.hide();
            memory::set_low_memory(&w, true);
        }
    }
    if let Some(b) = bounds {
        apply_bounds(&target, b).map_err(|e| e.to_string())?;
    }
    memory::set_low_memory(&target, false);
    target.show().map_err(|e| e.to_string())?;
    let _ = target.set_focus();
    Ok(())
}

#[tauri::command]
async fn hide_accounts(webview: Webview, app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    require_main(&webview)?;
    state.view.lock().unwrap().visible = None;
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) {
            let _ = w.hide();
            memory::set_low_memory(&w, true);
        }
    }
    Ok(())
}

/// Close an account's tab (frees its memory; the login stays saved).
#[tauri::command]
async fn close_account_view(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    close_view(&app, &state, &id);
    Ok(())
}

/// The UI reports where the tab content area is, on every resize.
#[tauri::command]
async fn set_view_bounds(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    bounds: Bounds,
) -> Result<(), String> {
    require_main(&webview)?;
    let visible = {
        let mut v = state.view.lock().unwrap();
        v.bounds = Some(bounds);
        v.visible.clone()
    };
    if let Some(id) = visible {
        if let Some(w) = app.get_webview(&label_for(&id)) {
            apply_bounds(&w, bounds).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- joining

/// Send one account into one exact server, logged in as that account.
/// Works without opening its tab.
#[tauri::command]
async fn join(webview: Webview, app: AppHandle, id: String, place_id: u64, job_id: String) -> Result<(), String> {
    require_main(&webview)?;
    check_id(&id)?;
    let job = job_id.trim();
    launch::join_url(place_id, job)?; // validates place and Job ID
    launch_as(&app, &id, place_id, Some(job)).await
}

// ---------------------------------------------------------------- servers & games

#[tauri::command]
async fn list_servers(
    webview: Webview,
    app: AppHandle,
    store: State<'_, Store>,
    place_id: u64,
    cursor: Option<String>,
    ascending: Option<bool>,
    via: Option<String>,
) -> Result<ServerPage, String> {
    require_main(&webview)?;
    let url = servers::servers_url_sorted(place_id, cursor.as_deref(), true, ascending.unwrap_or(false));
    let via = via_account(&store, via);
    match fetch_servers(&app, via.as_deref(), &url).await {
        // The account page couldn't be used (not loaded, signed out): go direct.
        Err(ServerError::Other(_)) if via.is_some() => fetch_servers(&app, None, &url).await,
        r => r,
    }
    .map_err(|e| e.to_string())
}

/// Seconds left before Irish may ask Roblox for servers again (0 = now).
#[tauri::command]
async fn server_cooldown(webview: Webview) -> Result<u64, String> {
    require_main(&webview)?;
    Ok(servers::cooldown_left().unwrap_or(0))
}

/// Are these saved / recently joined servers still running?
#[tauri::command]
async fn check_servers(
    webview: Webview,
    app: AppHandle,
    store: State<'_, Store>,
    place_id: u64,
    job_ids: Vec<String>,
    via: Option<String>,
) -> Result<Vec<ServerCheck>, String> {
    require_main(&webview)?;
    if job_ids.len() > 50 {
        return Err("Too many servers to check at once".into());
    }
    // Background checks never queue behind a cooldown: skip until it's over.
    if let Some(left) = servers::cooldown_left() {
        return Err(ServerError::RateLimited(left).to_string());
    }
    let via = via_account(&store, via);
    // At most 4 pages (200 servers) per check, full servers included.
    Ok(servers::check_servers_with(&job_ids, 4, |cursor| {
        let app = app.clone();
        let via = via.clone();
        async move {
            let url = servers::servers_url(place_id, cursor.as_deref(), false);
            fetch_servers(&app, via.as_deref(), &url).await
        }
    })
    .await)
}

#[tauri::command]
async fn game_info(webview: Webview, state: State<'_, AppState>, place_id: u64) -> Result<Option<GameInfo>, String> {
    require_main(&webview)?;
    games::game_info(&state.http, place_id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn avatars(
    webview: Webview,
    state: State<'_, AppState>,
    user_ids: Vec<u64>,
) -> Result<HashMap<String, String>, String> {
    require_main(&webview)?;
    let map = games::avatars(&state.http, &user_ids).await.map_err(|e| e.to_string())?;
    Ok(map.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// Friends of this account who are in a game right now (asked through the
/// account's own roblox.com tab, so it uses that account's login).
#[tauri::command]
async fn friends_in_game(webview: Webview, app: AppHandle, id: String) -> Result<Vec<FriendInGame>, String> {
    require_main(&webview)?;
    check_id(&id)?;
    let w = ready_view(&app, &id).await?;
    let v = webjs::eval_promise(&w, webjs::FRIENDS_JS, Duration::from_secs(30)).await?;
    serde_json::from_value(v).map_err(|e| format!("unexpected answer: {e}"))
}

// ---------------------------------------------------------------- clients

/// Running Roblox clients, matched to accounts. With `name_windows`, each
/// matched window is titled "Roblox · <account>" so Alt-Tab shows who's who.
#[tauri::command]
async fn list_clients(
    webview: Webview,
    state: State<'_, AppState>,
    store: State<'_, Store>,
    app: AppHandle,
    name_windows: bool,
    hide_taskbar: Option<bool>,
) -> Result<Vec<ClientInfo>, String> {
    require_main(&webview)?;
    let procs = clients::list_processes();
    {
        let alive = |pid: &u32| procs.iter().any(|p| p.pid == *pid);
        state.parked.lock().unwrap().retain(|pid, _| alive(pid));
        let mut thumbs = state.thumbs.lock().unwrap();
        let dead: Vec<u32> = thumbs.keys().copied().filter(|p| !alive(p)).collect();
        for pid in dead {
            if let Some(id) = thumbs.remove(&pid) {
                clients::thumb_unregister(id);
            }
        }
    }
    // Explorer can add a button back (e.g. when a window is restored), so
    // this is re-applied on every refresh while the option is on.
    if let Some(hidden) = hide_taskbar {
        let hwnds: Vec<isize> = procs.iter().filter_map(|p| clients::hwnd_of(p.pid)).collect();
        if !hwnds.is_empty() {
            let _ = app.run_on_main_thread(move || taskbar::set_hidden(&hwnds, hidden));
        }
    }
    let parked = state.parked.lock().unwrap().clone();
    let owners = {
        let mut o = state.clients.lock().unwrap();
        o.by_pid.retain(|pid, _| procs.iter().any(|p| p.pid == *pid));
        let now = unix_now();
        o.pending.retain(|(_, t)| now.saturating_sub(*t) < 180);
        // Oldest launch first: it takes the earliest new process after it.
        o.pending.sort_by_key(|(_, t)| *t);
        let mut i = 0;
        while i < o.pending.len() {
            let (acc, t) = o.pending[i].clone();
            let found = procs
                .iter()
                .filter(|p| !o.by_pid.contains_key(&p.pid))
                .filter(|p| p.started_at + 3 >= t && p.started_at <= t + 120)
                .min_by_key(|p| p.started_at)
                .map(|p| p.pid);
            match found {
                Some(pid) => {
                    o.by_pid.insert(pid, acc);
                    o.pending.remove(i);
                }
                None => i += 1,
            }
        }
        o.by_pid.clone()
    };
    let names: HashMap<String, String> = store
        .list()
        .into_iter()
        .map(|a| {
            let n = a.display_name.clone().or(a.username.clone()).unwrap_or_else(|| "account".into());
            (a.id, n)
        })
        .collect();
    Ok(procs
        .into_iter()
        .map(|p| {
            let account_id = owners.get(&p.pid).cloned();
            if name_windows {
                if let Some(n) = account_id.as_ref().and_then(|a| names.get(a)) {
                    let _ = clients::set_title(p.pid, &format!("Roblox · {n}"));
                }
            } else {
                // Turned off: put back the name Roblox gives its window.
                let _ = clients::reset_title(p.pid, "Roblox · ", "Roblox");
            }
            ClientInfo {
                pid: p.pid,
                account_id,
                started_at: p.started_at,
                memory_mb: p.memory_mb,
                window: match clients::window_state(p.pid) {
                    clients::WindowState::Open => "open",
                    clients::WindowState::Minimized => "minimized",
                    clients::WindowState::None => "none",
                },
                parked: parked.contains_key(&p.pid),
                watch: state.monitor.lock().unwrap().status(p.pid),
            }
        })
        .collect())
}

/// focus, minimize or close one client.
#[tauri::command]
async fn client_action(webview: Webview, state: State<'_, AppState>, pid: u32, action: String) -> Result<(), String> {
    require_main(&webview)?;
    if !clients::is_client(pid) {
        return Err("That Roblox client is no longer running".into());
    }
    match action.as_str() {
        "focus" => {
            unpark(&state, pid);
            // You're about to use it: don't end it for being idle.
            state.monitor.lock().unwrap().cancel_end(pid);
            clients::focus(pid)
        }
        "minimize" => clients::minimize(pid),
        "park" => park(&state, pid),
        "unpark" => {
            unpark(&state, pid);
            Ok(())
        }
        // End the process, like Task Manager's End task.
        "kill" => {
            state.parked.lock().unwrap().remove(&pid);
            clients::kill(pid)
        }
        _ => Err("unknown action".into()),
    }
}

/// Move a client just off-screen; it keeps running and its preview stays live.
fn park(state: &AppState, pid: u32) -> Result<(), String> {
    if state.parked.lock().unwrap().contains_key(&pid) {
        return Ok(());
    }
    // A minimized window has no position worth keeping; give it a normal size.
    let was = match clients::window_rect(pid) {
        Some(r) if r.w > 200 && r.h > 150 && r.x > -30000 => r,
        _ => clients::Rect { x: 100, y: 100, w: 1280, h: 720 },
    };
    clients::place(pid, clients::Rect { x: clients::park_x(), y: was.y.max(0), w: was.w, h: was.h })?;
    state.parked.lock().unwrap().insert(pid, was);
    Ok(())
}

fn unpark(state: &AppState, pid: u32) {
    if let Some(was) = state.parked.lock().unwrap().remove(&pid) {
        let _ = clients::place(pid, was);
    }
}

#[derive(Debug, Deserialize)]
struct ThumbSlot {
    pid: u32,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Live previews for the Clients page. `slots` are the on-screen boxes in
/// Irish window pixels; previews not listed are removed.
#[tauri::command]
async fn set_thumbnails(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    slots: Vec<ThumbSlot>,
) -> Result<(), String> {
    require_main(&webview)?;
    let dest = main_hwnd(&app)?;
    let mut thumbs = state.thumbs.lock().unwrap();
    let wanted: Vec<u32> = slots.iter().map(|s| s.pid).collect();
    let stale: Vec<u32> = thumbs.keys().copied().filter(|p| !wanted.contains(p)).collect();
    for pid in stale {
        if let Some(id) = thumbs.remove(&pid) {
            clients::thumb_unregister(id);
        }
    }
    for s in slots {
        let id = match thumbs.get(&s.pid) {
            Some(id) => *id,
            None => match clients::thumb_register(dest, s.pid) {
                Ok(id) => {
                    thumbs.insert(s.pid, id);
                    id
                }
                Err(_) => continue, // no window yet; try again next time
            },
        };
        let slot = clients::Rect { x: s.x.round() as i32, y: s.y.round() as i32, w: s.w.round() as i32, h: s.h.round() as i32 };
        if clients::thumb_update(id, slot, true).is_err() {
            clients::thumb_unregister(id);
            thumbs.remove(&s.pid);
        }
    }
    Ok(())
}

#[cfg(windows)]
fn main_hwnd(app: &AppHandle) -> Result<isize, String> {
    let w = app.get_window("main").ok_or("main window missing")?;
    w.hwnd().map(|h| h.0 as isize).map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn main_hwnd(_app: &AppHandle) -> Result<isize, String> {
    Err("previews only work on Windows".into())
}

/// Arrange clients in a grid on the main screen, or minimize them all.
#[tauri::command]
async fn clients_arrange(
    webview: Webview,
    state: State<'_, AppState>,
    pids: Vec<u32>,
    mode: String,
) -> Result<(), String> {
    require_main(&webview)?;
    let running: Vec<u32> = clients::list_processes().into_iter().map(|c| c.pid).collect();
    let pids: Vec<u32> = pids.into_iter().filter(|p| running.contains(p)).collect();
    match mode.as_str() {
        "minimize" => {
            for pid in pids {
                let _ = clients::minimize(pid);
            }
            Ok(())
        }
        "park" => {
            for pid in pids {
                let _ = park(&state, pid);
            }
            Ok(())
        }
        "unpark" => {
            for pid in pids {
                unpark(&state, pid);
            }
            Ok(())
        }
        "tile" => {
            for pid in &pids {
                state.parked.lock().unwrap().remove(pid);
            }
            let area = clients::work_area().ok_or("Couldn't read the screen size")?;
            for (pid, r) in pids.iter().zip(clients::tile_rects(pids.len(), area)) {
                let _ = clients::place(*pid, r);
            }
            Ok(())
        }
        _ => Err("unknown arrangement".into()),
    }
}

/// Open a credits link in the default browser. Only known sites.
#[tauri::command]
async fn open_link(webview: Webview, url: String) -> Result<(), String> {
    require_main(&webview)?;
    const ALLOWED: [&str; 4] = [
        "https://github.com/",
        "https://www.anthropic.com/",
        "https://tauri.app/",
        "https://vercel.com/font",
    ];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) || url.contains(char::is_whitespace) {
        return Err("link not allowed".into());
    }
    open::that_detached(&url).map_err(|e| e.to_string())
}

fn main() {
    // Take the lock before anything else, so it is in place before any
    // client starts. The holder keeps it on its own thread.
    let multi_path = multi::config_path("dev.hanazono.irish");
    let multi_cfg = MultiConfig::load(&multi_path);
    let holder = Holder::start(multi_cfg.order());

    tauri::Builder::default()
        .manage(AppState {
            holder,
            multi: Mutex::new(multi_cfg),
            multi_path,
            http: servers::client(),
            view: Mutex::new(ViewState::default()),
            clients: Mutex::new(ClientOwners::default()),
            last_used: Mutex::new(HashMap::new()),
            thumbs: Mutex::new(HashMap::new()),
            parked: Mutex::new(HashMap::new()),
            monitor: std::sync::Arc::new(Mutex::new(monitor::Monitor::default())),
            overlay: Mutex::new((vec![], "#e5484d".into())),
            hotkeys: Mutex::new(desk::Hotkeys::default()),
            quitting: std::sync::atomic::AtomicBool::new(false),
            close_asked: std::sync::atomic::AtomicU64::new(0),
            close_seen: std::sync::atomic::AtomicU64::new(0),
        })
        // Opening Irish again (Start menu, shortcut) shows the running copy.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| desk::show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|window, event| {
            // Closing the window asks the UI what to do (keep running in
            // the tray or quit), unless Quit was already chosen.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let state = app.state::<AppState>();
                if window.label() == "main" && !state.quitting.load(std::sync::atomic::Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = app.emit_to("main", "close-requested", ());
                    // The UI answers with close_seen. If it's frozen and doesn't
                    // within 4 s, the close button still has to work: quit.
                    let ticket = state.close_asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
                    let app = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(4));
                        let state = app.state::<AppState>();
                        if state.close_seen.load(std::sync::atomic::Ordering::SeqCst) < ticket {
                            state.quitting.store(true, std::sync::atomic::Ordering::SeqCst);
                            app.exit(0);
                        }
                    });
                }
            }
        })
        .setup(|app| {
            migrate_old_profiles(app.handle());
            let root = app.path().app_local_data_dir()?;
            app.manage(Store::new(&root)?);
            start_idle_closer(app.handle().clone());
            if let Err(e) = desk::create_tray(app.handle()) {
                eprintln!("tray icon: {e}");
            }
            // The window starts hidden (tauri.conf.json); a start from the
            // Windows startup entry stays in the tray.
            if std::env::args().any(|a| a == desk::HIDDEN_ARG) {
                // Make sure it stays hidden even if Windows showed it while maximizing.
                if let Some(w) = app.get_window("main") {
                    let _ = w.hide();
                }
            } else {
                desk::show_main(app.handle());
            }
            let handle = app.handle().clone();
            monitor::start(
                app.state::<AppState>().monitor.clone(),
                move |e| {
                    let state = handle.state::<AppState>();
                    let owner = state.clients.lock().unwrap().by_pid.get(&e.pid).cloned();
                    let mode = state.monitor.lock().unwrap().prefs.notify;
                    let who = owner
                        .as_deref()
                        .and_then(|id| handle.state::<Store>().get(id))
                        .and_then(|a| a.display_name.or(a.username))
                        .unwrap_or_else(|| format!("Client {}", e.pid));
                    let what = match e.kind {
                        rbx_core::robloxlog::Disconnect::Idle => "Idle-kicked",
                        rbx_core::robloxlog::Disconnect::Kicked => "Kicked",
                        rbx_core::robloxlog::Disconnect::Lost => "Lost connection",
                        _ => "Disconnected",
                    };
                    let mut body = e.message.clone().unwrap_or_default();
                    if let Some(c) = e.code {
                        body = if body.is_empty() { format!("Error {c}") } else { format!("{body} (error {c})") };
                    }
                    body = if body.is_empty() { format!("Irish: {}", e.action) } else { format!("{body}. Irish: {}", e.action) };
                    desk::notify(&handle, mode, &format!("{who}: {what}"), &body);
                    let _ = handle.emit_to("main", "client-event", (owner, e));
                },
                clients::kill,
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            status,
            set_tray_presets,
            hide_to_tray,
            close_seen,
            quit_app,
            autostart,
            set_autostart,
            set_hotkeys,
            export_accounts,
            reveal_export,
            peek_accounts_file,
            import_accounts,
            account_url,
            sync_overlay,
            account_nav,
            analytics,
            set_prefs,
            multi_info,
            set_multi,
            list_accounts,
            begin_sign_in,
            cancel_sign_in,
            remove_account,
            refresh_identity,
            show_account,
            hide_accounts,
            close_account_view,
            set_view_bounds,
            join,
            list_servers,
            server_cooldown,
            check_servers,
            game_info,
            avatars,
            friends_in_game,
            list_clients,
            client_action,
            set_thumbnails,
            open_link,
            clients_arrange
        ])
        .run(tauri::generate_context!())
        .expect("error while running Irish");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlay_actions_are_only_ours() {
        let u = |s: &str| s.parse::<tauri::Url>().unwrap();
        assert_eq!(
            overlay_action(&u("https://www.roblox.com/__irish/servers?place=606849621&name=Jailbreak")),
            Some(("servers".into(), 606849621, "Jailbreak".into()))
        );
        assert_eq!(overlay_action(&u("https://www.roblox.com/__irish/delete?place=1")), None);
        assert_eq!(overlay_action(&u("https://evil.com/__irish/save?place=1")), None);
        assert_eq!(overlay_action(&u("https://www.roblox.com/games/1")), None);
        assert_eq!(overlay_action(&u("https://www.roblox.com/__irish/save?place=0")), None);
    }

    #[test]
    fn default_hotkeys_parse() {
        for k in ["Ctrl+Alt+KeyN", "Ctrl+Alt+KeyP", "Ctrl+Alt+KeyH", "Ctrl+Alt+KeyI", "Ctrl+Shift+Digit1", "F9"] {
            assert!(k.parse::<tauri_plugin_global_shortcut::Shortcut>().is_ok(), "{k}");
        }
    }

    #[test]
    fn overlay_script_fills_in_safely() {
        let js = overlay_script(&[1, 2], "#123abc");
        assert!(js.contains("new Set([1,2])") && js.contains("\"#123abc\""));
        let js = overlay_script(&[], "red\"};alert(1);//");
        assert!(js.contains("\"#e5484d\"") && !js.contains("alert(1)"));
    }
}
