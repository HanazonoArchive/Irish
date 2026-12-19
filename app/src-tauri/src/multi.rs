//! Multi-instance settings: which lock method to use, how to start Roblox,
//! and which methods failed before. Saved next to the account data, and read
//! before the window opens so the lock is in place before any client starts.

use rbx_core::instance::{auto_order, Method};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// How Irish starts a Roblox client.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Route {
    /// Through the registered launcher; start the client directly if Windows
    /// can't open the link.
    #[default]
    Auto,
    /// Always through the registered launcher (Roblox, Bloxstrap, Fishstrap).
    Launcher,
    /// Always start RobloxPlayerBeta.exe directly.
    Direct,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MultiConfig {
    /// A fixed method, or `None` for Auto.
    pub method: Option<Method>,
    pub route: Route,
    /// Methods Auto saw fail, oldest first. Auto tries them last.
    pub demoted: Vec<Method>,
}

impl MultiConfig {
    pub fn order(&self) -> Vec<Method> {
        match self.method {
            Some(m) => vec![m],
            None => auto_order(&self.demoted),
        }
    }

    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    pub fn save(&self, path: &Path) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(s) = serde_json::to_string_pretty(self) {
            let _ = std::fs::write(path, s);
        }
    }

    /// Note that `m` failed. Returns false if it was already noted.
    pub fn demote(&mut self, m: Method) -> bool {
        if self.demoted.contains(&m) {
            // Seen failing before: move it to the very back.
            self.demoted.retain(|x| *x != m);
            self.demoted.push(m);
            false
        } else {
            self.demoted.push(m);
            true
        }
    }
}

/// Where the settings live. Tauri's app_local_data_dir is
/// %LOCALAPPDATA%\<identifier> on Windows; this has to be known before
/// Tauri starts.
pub fn config_path(identifier: &str) -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
        .unwrap_or_else(std::env::temp_dir);
    base.join(identifier).join("multi-instance.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_puts_failed_methods_last() {
        let mut c = MultiConfig::default();
        assert_eq!(c.order(), Method::ALL.to_vec());
        assert!(c.demote(Method::Standard));
        assert_eq!(c.order()[0], Method::EventAsMutex);
        assert!(!c.demote(Method::Standard));
        c.method = Some(Method::MutexOnly);
        assert_eq!(c.order(), vec![Method::MutexOnly]);
    }

    #[test]
    fn old_or_partial_files_still_load() {
        let c: MultiConfig = serde_json::from_str(r#"{"route":"direct"}"#).unwrap();
        assert_eq!(c.route, Route::Direct);
        assert!(c.method.is_none());
        let c: MultiConfig = serde_json::from_str(r#"{"method":"event-as-mutex","demoted":["standard"]}"#).unwrap();
        assert_eq!(c.method, Some(Method::EventAsMutex));
    }
}
