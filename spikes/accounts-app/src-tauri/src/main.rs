//! Spikes 2 and 3.
//!
//! Spike 2: each account gets its own webview window with its own data
//! folder, so each keeps its own roblox.com login. We never read the cookies.
//!
//! Spike 3: "Join" loads the join URL inside that account's window.
//! roblox.com makes the launch ticket in that session and navigates to a
//! `roblox-player:` URI. We catch that navigation and hand the URI to Windows
//! without storing or logging it (it contains a short-lived login ticket).

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rbx_core::instance::{running_clients, LockState, MultiInstanceGuard};
use rbx_core::launch;
use rbx_core::servers::{self, ServerPage};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window};

struct AppState {
    lock: Mutex<LockInfo>,
    http: rbx_core::reqwest::Client,
}

struct LockInfo {
    // Kept alive for the whole app; dropping it releases the lock.
    _guard: Option<MultiInstanceGuard>,
    status: String,
}

const ACCOUNT_PREFIX: &str = "acct-";

/// Commands may only come from the local control window.
fn require_main(window: &Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("not allowed from this window".into())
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

#[tauri::command]
fn lock_status(window: Window, state: State<AppState>) -> Result<String, String> {
    require_main(&window)?;
    Ok(state.lock.lock().unwrap().status.clone())
}

#[tauri::command]
fn running(window: Window) -> Result<usize, String> {
    require_main(&window)?;
    Ok(running_clients())
}

/// Accounts that have a saved profile folder.
#[tauri::command]
fn list_accounts(window: Window, app: AppHandle) -> Result<Vec<String>, String> {
    require_main(&window)?;
    let mut names: Vec<String> = std::fs::read_dir(profiles_dir(&app)?)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| launch::is_valid_account_name(n))
        .collect();
    names.sort();
    Ok(names)
}

/// Open (or focus) the window for an account. A new account starts at the login page.
///
/// Must be async: on Windows, creating a webview window from a synchronous
/// command deadlocks and the new window stays blank.
#[tauri::command]
async fn open_account(window: Window, app: AppHandle, name: String) -> Result<(), String> {
    require_main(&window)?;
    if !launch::is_valid_account_name(&name) {
        return Err("Use 1-32 letters, numbers, - or _".into());
    }
    let label = format!("{ACCOUNT_PREFIX}{name}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.show();
        return w.set_focus().map_err(|e| e.to_string());
    }

    let data_dir = profiles_dir(&app)?.join(&name);
    let start = "https://www.roblox.com/home".parse().unwrap();
    let emit_app = app.clone();
    let account = name.clone();

    WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(start))
        .title(format!("Account: {name}"))
        .inner_size(1000.0, 720.0)
        .data_directory(data_dir)
        .on_navigation(move |url| {
            if launch::is_player_uri(url.scheme()) {
                // Hand the launch URI to Windows. Never log or store it.
                let ok = open::that_detached(url.as_str()).is_ok();
                let _ = emit_app.emit_to("main", "launched", (account.clone(), ok));
                return false;
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Spike 3: send one account into one exact server.
#[tauri::command]
async fn join(
    window: Window,
    app: AppHandle,
    name: String,
    place_id: u64,
    job_id: String,
) -> Result<(), String> {
    require_main(&window)?;
    let url = launch::join_url(place_id, job_id.trim())?;
    let label = format!("{ACCOUNT_PREFIX}{name}");
    let w = app
        .get_webview_window(&label)
        .ok_or("Open that account's window first")?;
    w.navigate(url.parse().map_err(|_| "bad URL")?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_servers(
    window: Window,
    state: State<'_, AppState>,
    place_id: u64,
    cursor: Option<String>,
) -> Result<ServerPage, String> {
    require_main(&window)?;
    servers::public_servers(&state.http, place_id, cursor.as_deref())
        .await
        .map_err(|e| e.to_string())
}

fn main() {
    // Take the lock on the main thread, before anything else, and keep it.
    let before = running_clients();
    let lock = match MultiInstanceGuard::acquire() {
        Ok(g) => {
            let status = match g.state {
                LockState::Held => "held".to_string(),
                LockState::AlreadyTaken => format!(
                    "taken: something created the lock first ({before} Roblox client(s) running). \
                     Close all Roblox clients and restart this app."
                ),
            };
            LockInfo { _guard: Some(g), status }
        }
        Err(e) => LockInfo { _guard: None, status: format!("unavailable: {e}") },
    };

    tauri::Builder::default()
        .manage(AppState { lock: Mutex::new(lock), http: servers::client() })
        .invoke_handler(tauri::generate_handler![
            lock_status,
            running,
            list_accounts,
            open_account,
            join,
            list_servers
        ])
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
