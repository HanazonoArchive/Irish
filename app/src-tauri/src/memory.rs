//! Keep Irish's own memory down. Every account has its own browser profile,
//! so each open account page is a separate set of WebView2 processes.
//!
//! - Hidden pages are put in WebView2's low-memory mode.
//! - Only the most recently used pages stay loaded; how many depends on the
//!   PC's memory (see `page_limit` in main.rs). Others close and reopen on
//!   demand, a few seconds slower the first time.

use std::time::Duration;

/// Hidden account pages unused this long close even when there's room.
pub const IDLE_CLOSE: Duration = Duration::from_secs(30 * 60);

/// Ask WebView2 to use as little memory as it can while `low` is set.
#[cfg(windows)]
pub fn set_low_memory(w: &tauri::Webview, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let _ = w.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        // Needs WebView2 Runtime 1.0.1774+; older runtimes just skip this.
        let Ok(c19) = core.cast::<ICoreWebView2_19>() else { return };
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = c19.SetMemoryUsageTargetLevel(level);
    });
}

#[cfg(not(windows))]
pub fn set_low_memory(_w: &tauri::Webview, _low: bool) {}
