//! Irish on the desktop: tray icon and menu, closing to the tray, starting
//! with Windows, notifications and global hotkeys.

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

use crate::AppState;
use rbx_core::clients;

pub const TRAY_ID: &str = "irish";
/// Passed by the Windows startup entry: start in the tray.
pub const HIDDEN_ARG: &str = "--hidden";

// ---------------------------------------------------------------- window

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Irish isn't in front: hidden in the tray, minimized, or another window has focus.
pub fn in_background(app: &AppHandle) -> bool {
    match app.get_window("main") {
        Some(w) => {
            !w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false) || !w.is_focused().unwrap_or(false)
        }
        None => true,
    }
}

// ---------------------------------------------------------------- tray

#[derive(Debug, Clone, Deserialize)]
pub struct PresetItem {
    pub id: String,
    pub name: String,
}

fn build_menu(app: &AppHandle, presets: &[PresetItem]) -> tauri::Result<Menu<tauri::Wry>> {
    let show = MenuItem::with_id(app, "show", "Show Irish", true, None::<&str>)?;
    let park = MenuItem::with_id(app, "park", "Park all Roblox windows", true, None::<&str>)?;
    let unpark = MenuItem::with_id(app, "unpark", "Bring all Roblox windows back", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Irish", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);
    let menu = Menu::new(app)?;
    menu.append(&show)?;
    menu.append(&sep()?)?;
    if presets.is_empty() {
        menu.append(&MenuItem::with_id(app, "no-presets", "No launch presets yet", false, None::<&str>)?)?;
    } else {
        let sub = Submenu::with_id(app, "presets", "Launch preset", true)?;
        for p in presets.iter().take(20) {
            let name: String = p.name.chars().take(60).collect();
            sub.append(&MenuItem::with_id(app, format!("preset:{}", p.id), name, true, None::<&str>)?)?;
        }
        menu.append(&sub)?;
    }
    menu.append(&sep()?)?;
    menu.append(&park)?;
    menu.append(&unpark)?;
    menu.append(&sep()?)?;
    menu.append(&quit)?;
    Ok(menu)
}

pub fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let mut b = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Irish")
        .menu(&build_menu(app, &[])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "show" => show_main(app),
            "park" => arrange_all(app, true),
            "unpark" => arrange_all(app, false),
            "quit" => {
                app.state::<AppState>().quitting.store(true, std::sync::atomic::Ordering::SeqCst);
                app.exit(0);
            }
            id => {
                if let Some(preset) = id.strip_prefix("preset:") {
                    let _ = app.emit_to("main", "run-preset", preset.to_string());
                }
            }
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        b = b.icon(icon);
    }
    b.build(app)?;
    Ok(())
}

pub fn set_tray_presets(app: &AppHandle, presets: &[PresetItem]) -> Result<(), String> {
    let tray = app.tray_by_id(TRAY_ID).ok_or("no tray icon")?;
    let menu = build_menu(app, presets).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- clients

fn running_pids() -> Vec<u32> {
    let mut list = clients::list_processes();
    list.sort_by_key(|c| (c.started_at, c.pid));
    list.into_iter().map(|c| c.pid).collect()
}

fn bring_up(app: &AppHandle, pid: u32) {
    let state = app.state::<AppState>();
    crate::unpark(&state, pid);
    state.monitor.lock().unwrap().cancel_end(pid);
    let _ = clients::focus(pid);
}

/// Park (move off-screen) or bring back every Roblox window.
pub fn arrange_all(app: &AppHandle, park: bool) {
    let state = app.state::<AppState>();
    for pid in running_pids() {
        if park {
            let _ = crate::park(&state, pid);
        } else {
            crate::unpark(&state, pid);
        }
    }
}

// ---------------------------------------------------------------- start with Windows

#[cfg(windows)]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const RUN_VALUE: &str = "Irish";

#[cfg(windows)]
fn reg(args: &[&str]) -> std::io::Result<std::process::Output> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("reg").args(args).creation_flags(CREATE_NO_WINDOW).output()
}

#[cfg(windows)]
pub fn autostart_enabled() -> bool {
    reg(&["query", RUN_KEY, "/v", RUN_VALUE]).map(|o| o.status.success()).unwrap_or(false)
}

/// Add or remove Irish from the programs Windows starts at sign-in (just
/// for this Windows user; no admin rights needed).
#[cfg(windows)]
pub fn set_autostart(on: bool) -> Result<(), String> {
    let out = if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let cmd = format!("\"{}\" {HIDDEN_ARG}", exe.display());
        reg(&["add", RUN_KEY, "/v", RUN_VALUE, "/t", "REG_SZ", "/d", &cmd, "/f"])
    } else {
        if !autostart_enabled() {
            return Ok(());
        }
        reg(&["delete", RUN_KEY, "/v", RUN_VALUE, "/f"])
    }
    .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(not(windows))]
pub fn autostart_enabled() -> bool {
    false
}

#[cfg(not(windows))]
pub fn set_autostart(_: bool) -> Result<(), String> {
    Err("Starting with Windows only works on Windows.".into())
}

// ---------------------------------------------------------------- notifications

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotifyMode {
    /// Only when Irish isn't the window in front.
    #[default]
    Background,
    Always,
    Off,
}

pub fn notify(app: &AppHandle, mode: NotifyMode, title: &str, body: &str) {
    let show = match mode {
        NotifyMode::Off => false,
        NotifyMode::Always => true,
        NotifyMode::Background => in_background(app),
    };
    if show {
        let _ = app.notification().builder().title(title).body(body).show();
    }
}

// ---------------------------------------------------------------- hotkeys

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Hotkeys {
    pub enabled: bool,
    /// Bring up the next Roblox window.
    pub next: String,
    /// Bring up the primary account's Roblox window.
    pub primary: String,
    /// Park every Roblox window, or bring them all back.
    pub park: String,
    /// Show or hide Irish.
    pub show: String,
    /// Account id of the primary account (for `primary`).
    pub primary_account: Option<String>,
}

/// Register the hotkeys, replacing any from before. Returns the ones Windows
/// refused (usually taken by another program), as (key, reason).
pub fn set_hotkeys(app: &AppHandle, keys: Hotkeys) -> Vec<(String, String)> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    *app.state::<AppState>().hotkeys.lock().unwrap() = keys.clone();
    if !keys.enabled {
        return vec![];
    }
    let mut failed = vec![];
    for (action, key) in [("next", &keys.next), ("primary", &keys.primary), ("park", &keys.park), ("show", &keys.show)] {
        let key = key.trim();
        if key.is_empty() {
            continue;
        }
        let shortcut: Shortcut = match key.parse() {
            Ok(s) => s,
            Err(e) => {
                failed.push((key.to_string(), format!("not a key Irish knows ({e})")));
                continue;
            }
        };
        let action = action.to_string();
        let r = gs.on_shortcut(shortcut, move |app, _, e| {
            if e.state() == ShortcutState::Pressed {
                run_hotkey(app, &action);
            }
        });
        if let Err(e) = r {
            failed.push((key.to_string(), format!("Windows refused it, probably another program uses it ({e})")));
        }
    }
    failed
}

fn run_hotkey(app: &AppHandle, action: &str) {
    match action {
        "next" => {
            let pids = running_pids();
            if pids.is_empty() {
                return;
            }
            let fg = clients::foreground_pid();
            let next = match fg.and_then(|f| pids.iter().position(|p| *p == f)) {
                Some(i) => pids[(i + 1) % pids.len()],
                None => pids[0],
            };
            bring_up(app, next);
        }
        "primary" => {
            let state = app.state::<AppState>();
            let primary = state.hotkeys.lock().unwrap().primary_account.clone();
            let pid = primary.and_then(|id| {
                let c = state.clients.lock().unwrap();
                c.by_pid.iter().find(|(_, owner)| **owner == id).map(|(pid, _)| *pid)
            });
            match pid {
                Some(pid) if running_pids().contains(&pid) => bring_up(app, pid),
                _ => notify(app, NotifyMode::Background, "Irish", "The primary account has no Roblox window open."),
            }
        }
        "park" => {
            let any_parked = {
                let state = app.state::<AppState>();
                let parked = state.parked.lock().unwrap();
                running_pids().iter().any(|p| parked.contains_key(p))
            };
            arrange_all(app, !any_parked);
        }
        "show" => {
            let visible_front = !in_background(app);
            if visible_front {
                if let Some(w) = app.get_window("main") {
                    let _ = if app.state::<AppState>().monitor.lock().unwrap().prefs.close_to_tray {
                        w.hide()
                    } else {
                        w.minimize()
                    };
                }
            } else {
                show_main(app);
            }
        }
        _ => {}
    }
}
