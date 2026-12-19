//! Irish: one window. The app's own UI is the `main` webview; each Roblox
//! account is a child webview (with its own login folder) laid over the
//! UI's content area and shown or hidden like a tab.
//!
//! Every command that creates or changes webviews is `async`: on Windows,
//! doing that from a synchronous command deadlocks the event loop.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rbx_core::instance::{running_clients, LockState, MultiInstanceGuard};
use rbx_core::launch;
use rbx_core::servers::{self, ServerCheck, ServerPage};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::webview::WebviewBuilder;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Webview, WebviewUrl,
};

const ACCOUNT_PREFIX: &str = "acct-";
const OLD_IDENTIFIER: &str = "dev.hanazono.rbxhub.spike";

struct AppState {
    lock_status: String,
    // Kept alive for the whole app; dropping it releases the lock.
    _guard: Option<MultiInstanceGuard>,
    http: rbx_core::reqwest::Client,
    view: Mutex<ViewState>,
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
    lock: String,
    clients: usize,
}

/// Commands may only come from the app's own UI, never from an account tab.
fn require_main(webview: &Webview) -> Result<(), String> {
    if webview.label() == "main" {
        Ok(())
    } else {
        Err("not allowed from this view".into())
    }
}

fn label_for(name: &str) -> String {
    format!("{ACCOUNT_PREFIX}{name}")
}

fn check_name(name: &str) -> Result<(), String> {
    if launch::is_valid_account_name(name) {
        Ok(())
    } else {
        Err("Use 1-32 letters, numbers, - or _".into())
    }
}

fn profiles_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("profiles");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Logins saved by the old spike build live under its old identifier. Move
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

/// Return the account's webview, creating it (hidden) if needed.
fn ensure_account_view(app: &AppHandle, name: &str, start: &str) -> Result<Webview, String> {
    let label = label_for(name);
    if let Some(w) = app.get_webview(&label) {
        return Ok(w);
    }
    let window = app.get_window("main").ok_or("main window missing")?;
    let data_dir = profiles_dir(app)?.join(name);
    let url = start.parse().map_err(|_| "bad URL")?;
    let emit_app = app.clone();
    let account = name.to_string();

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .data_directory(data_dir)
        .on_navigation(move |url| {
            if launch::is_player_uri(url.scheme()) {
                // Hand the launch URI to Windows. Never log or store it:
                // it carries a short-lived login ticket.
                let ok = open::that_detached(url.as_str()).is_ok();
                let _ = emit_app.emit_to("main", "launched", (account.clone(), ok));
                return false;
            }
            true
        });

    let w = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|e| e.to_string())?;
    w.hide().map_err(|e| e.to_string())?;
    Ok(w)
}

#[tauri::command]
async fn status(webview: Webview, state: State<'_, AppState>) -> Result<Status, String> {
    require_main(&webview)?;
    Ok(Status { lock: state.lock_status.clone(), clients: running_clients() })
}

/// Accounts that have a saved profile folder.
#[tauri::command]
async fn list_accounts(webview: Webview, app: AppHandle) -> Result<Vec<String>, String> {
    require_main(&webview)?;
    let mut names: Vec<String> = std::fs::read_dir(profiles_dir(&app)?)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| launch::is_valid_account_name(n))
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    Ok(names)
}

#[tauri::command]
async fn add_account(webview: Webview, app: AppHandle, name: String) -> Result<(), String> {
    require_main(&webview)?;
    check_name(&name)?;
    std::fs::create_dir_all(profiles_dir(&app)?.join(&name)).map_err(|e| e.to_string())
}

/// Close the account's tab and delete its saved login.
#[tauri::command]
async fn remove_account(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_name(&name)?;
    if let Some(w) = app.get_webview(&label_for(&name)) {
        let _ = w.close();
    }
    {
        let mut v = state.view.lock().unwrap();
        if v.visible.as_deref() == Some(name.as_str()) {
            v.visible = None;
        }
    }
    // WebView2 can hold files for a moment after closing; retry briefly.
    let dir = profiles_dir(&app)?.join(&name);
    for _ in 0..10 {
        match std::fs::remove_dir_all(&dir) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(_) => tokio_sleep(300).await,
        }
    }
    Err("Could not delete the saved login yet. Close the app and try again.".into())
}

async fn tokio_sleep(ms: u64) {
    tauri::async_runtime::spawn_blocking(move || std::thread::sleep(std::time::Duration::from_millis(ms)))
        .await
        .ok();
}

/// Show an account as the active tab (creating its webview if needed).
#[tauri::command]
async fn show_account(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_name(&name)?;
    let target = ensure_account_view(&app, &name, "https://www.roblox.com/home")?;
    let bounds = {
        let mut v = state.view.lock().unwrap();
        v.visible = Some(name.clone());
        v.bounds
    };
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) && label != target.label() {
            let _ = w.hide();
        }
    }
    if let Some(b) = bounds {
        apply_bounds(&target, b).map_err(|e| e.to_string())?;
    }
    target.show().map_err(|e| e.to_string())?;
    let _ = target.set_focus();
    Ok(())
}

/// Back to the app's own pages: hide every account tab.
#[tauri::command]
async fn hide_accounts(
    webview: Webview,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    require_main(&webview)?;
    state.view.lock().unwrap().visible = None;
    for (label, w) in app.webviews() {
        if label.starts_with(ACCOUNT_PREFIX) {
            let _ = w.hide();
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
    name: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_name(&name)?;
    {
        let mut v = state.view.lock().unwrap();
        if v.visible.as_deref() == Some(name.as_str()) {
            v.visible = None;
        }
    }
    if let Some(w) = app.get_webview(&label_for(&name)) {
        w.close().map_err(|e| e.to_string())?;
    }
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
    if let Some(name) = visible {
        if let Some(w) = app.get_webview(&label_for(&name)) {
            apply_bounds(&w, bounds).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Send one account into one exact server. Works without opening its tab.
#[tauri::command]
async fn join(
    webview: Webview,
    app: AppHandle,
    name: String,
    place_id: u64,
    job_id: String,
) -> Result<(), String> {
    require_main(&webview)?;
    check_name(&name)?;
    let url = launch::join_url(place_id, job_id.trim())?;
    let existed = app.get_webview(&label_for(&name)).is_some();
    let w = ensure_account_view(&app, &name, &url)?;
    if existed {
        w.navigate(url.parse().map_err(|_| "bad URL")?).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn list_servers(
    webview: Webview,
    state: State<'_, AppState>,
    place_id: u64,
    cursor: Option<String>,
) -> Result<ServerPage, String> {
    require_main(&webview)?;
    servers::public_servers(&state.http, place_id, cursor.as_deref())
        .await
        .map_err(|e| e.to_string())
}

/// Are these saved / recently joined servers still running?
#[tauri::command]
async fn check_servers(
    webview: Webview,
    state: State<'_, AppState>,
    place_id: u64,
    job_ids: Vec<String>,
) -> Result<Vec<ServerCheck>, String> {
    require_main(&webview)?;
    if job_ids.len() > 50 {
        return Err("Too many servers to check at once".into());
    }
    Ok(servers::check_servers(&state.http, place_id, &job_ids, 10).await)
}

fn main() {
    // Take the lock on the main thread, before anything else, and keep it.
    let before = running_clients();
    let (guard, lock_status) = match MultiInstanceGuard::acquire() {
        Ok(g) => {
            let s = match g.state {
                LockState::Held => "held".to_string(),
                LockState::AlreadyTaken => format!(
                    "taken: something created the lock first ({before} Roblox client(s) running). \
                     Close all Roblox clients and restart Irish."
                ),
            };
            (Some(g), s)
        }
        Err(e) => (None, format!("unavailable: {e}")),
    };

    tauri::Builder::default()
        .manage(AppState {
            lock_status,
            _guard: guard,
            http: servers::client(),
            view: Mutex::new(ViewState::default()),
        })
        .setup(|app| {
            migrate_old_profiles(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            status,
            list_accounts,
            add_account,
            remove_account,
            show_account,
            hide_accounts,
            close_account_view,
            set_view_bounds,
            join,
            list_servers,
            check_servers
        ])
        .run(tauri::generate_context!())
        .expect("error while running Irish");
}
