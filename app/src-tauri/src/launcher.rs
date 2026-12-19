//! Answer WebView2's "This site is trying to open <app>" prompt for Roblox.
//!
//! roblox.com starts the game by opening a `roblox-player:` link (often from
//! inside a frame). WebView2 then shows its own Open/Cancel prompt inside
//! the account's tab, which is usually hidden. Here we handle WebView2's
//! LaunchingExternalUriScheme event: for Roblox launch links that come from
//! roblox.com we skip the prompt and hand the link to Windows ourselves, so
//! it opens whatever is registered (Roblox, Bloxstrap, Fishstrap).
//! Any other app link keeps WebView2's normal prompt.

/// Schemes the Roblox website uses to start the desktop client.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_roblox_launch(uri: &str) -> bool {
    let scheme = uri.split(':').next().unwrap_or("").to_ascii_lowercase();
    matches!(scheme.as_str(), "roblox-player" | "roblox")
}

/// Only roblox.com (or a subdomain) may launch without asking.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_roblox_origin(origin: &str) -> bool {
    let host = origin
        .trim_start_matches("https://")
        .split(['/', ':'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    origin.starts_with("https://") && (host == "roblox.com" || host.ends_with(".roblox.com"))
}

/// Install the handler on an account webview. `on_launch` gets the link and
/// must open it; it never logs or stores it (it carries a login ticket).
#[cfg(windows)]
pub fn install(w: &tauri::Webview, on_launch: impl Fn(String) + Send + 'static) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_18;
    use webview2_com::{take_pwstr, LaunchingExternalUriSchemeEventHandler};
    use windows_core::{Interface, PWSTR};

    let _ = w.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        // Needs WebView2 Runtime 1.0.1823+; older runtimes keep the prompt.
        let Ok(core18) = core.cast::<ICoreWebView2_18>() else { return };
        let handler = LaunchingExternalUriSchemeEventHandler::create(Box::new(move |_wv, args| {
            let Some(args) = args else { return Ok(()) };
            let mut uri = PWSTR::null();
            args.Uri(&mut uri)?;
            let uri = take_pwstr(uri);
            let mut origin = PWSTR::null();
            args.InitiatingOrigin(&mut origin)?;
            let origin = take_pwstr(origin);
            if is_roblox_launch(&uri) && is_roblox_origin(&origin) {
                args.SetCancel(true)?; // no prompt
                on_launch(uri);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core18.add_LaunchingExternalUriScheme(&handler, &mut token);
    });
}

#[cfg(not(windows))]
pub fn install(_w: &tauri::Webview, _on_launch: impl Fn(String) + Send + 'static) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_links() {
        assert!(is_roblox_launch("roblox-player:1+launchmode:play"));
        assert!(is_roblox_launch("ROBLOX://placeId=1"));
        assert!(!is_roblox_launch("mailto:a@b.c"));
    }

    #[test]
    fn origins() {
        assert!(is_roblox_origin("https://www.roblox.com"));
        assert!(is_roblox_origin("https://roblox.com/"));
        assert!(!is_roblox_origin("https://roblox.com.evil.net"));
        assert!(!is_roblox_origin("http://www.roblox.com"));
        assert!(!is_roblox_origin("https://notroblox.com"));
    }
}
