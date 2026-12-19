//! Which program opens Roblox, and starting the client directly.
//!
//! A `roblox-player:` link is handed to whatever Windows has registered for
//! it: Roblox's own launcher, Bloxstrap or Fishstrap. Since March 2024 every
//! one of them passes the link to `RobloxPlayerBeta.exe` unchanged, so Irish
//! can also start that exe itself with the link as its only argument. That
//! skips the launcher (and any check it makes), which is the fallback when a
//! launcher won't start a second client.

use serde::Serialize;
use std::path::{Path, PathBuf};

use crate::instance::CLIENT_PROCESS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum LauncherKind {
    Official,
    Bloxstrap,
    Fishstrap,
    Other,
    /// Nothing is registered for `roblox-player:` links.
    None,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherInfo {
    pub kind: LauncherKind,
    /// The registered command, as Windows has it.
    pub command: Option<String>,
    /// The client Irish would start for a direct launch.
    pub client: Option<String>,
}

/// Work out the launcher from the registered command line.
pub fn kind_of(command: &str) -> LauncherKind {
    let c = command.to_ascii_lowercase();
    if c.contains("fishstrap") {
        LauncherKind::Fishstrap
    } else if c.contains("bloxstrap") {
        LauncherKind::Bloxstrap
    } else if c.contains("robloxplayerbeta") || c.contains("robloxplayerlauncher") || c.contains("\\roblox\\") {
        LauncherKind::Official
    } else if c.trim().is_empty() {
        LauncherKind::None
    } else {
        LauncherKind::Other
    }
}

/// The program path at the start of a command line (quoted or not).
pub fn exe_of(command: &str) -> Option<PathBuf> {
    let c = command.trim();
    let path = if let Some(rest) = c.strip_prefix('"') {
        rest.split('"').next()?
    } else {
        // Unquoted: up to ".exe".
        let lower = c.to_ascii_lowercase();
        let end = lower.find(".exe")? + 4;
        &c[..end]
    };
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Folders that can hold Roblox versions, most relevant first.
pub fn version_roots(local_app_data: &Path, command: Option<&str>) -> Vec<PathBuf> {
    let mut roots = vec![];
    if let Some(exe) = command.and_then(exe_of) {
        if let Some(dir) = exe.parent() {
            // A launcher's own folder (Bloxstrap\Versions, Fishstrap\Versions).
            roots.push(dir.join("Versions"));
            // The official exe lives inside Versions\version-xxx already.
            if let Some(versions) = dir.parent() {
                roots.push(versions.to_path_buf());
            }
        }
    }
    for name in ["Fishstrap", "Bloxstrap", "Roblox"] {
        roots.push(local_app_data.join(name).join("Versions"));
    }
    let mut seen = vec![];
    roots.retain(|r| {
        let fresh = !seen.contains(r);
        seen.push(r.clone());
        fresh
    });
    roots
}

/// The newest `RobloxPlayerBeta.exe`, looking in `roots` in order. The first
/// root that has any client wins, so a launcher's own copy (with its mods)
/// beats a leftover official install.
pub fn newest_client(roots: &[PathBuf]) -> Option<PathBuf> {
    for root in roots {
        let Ok(dirs) = std::fs::read_dir(root) else { continue };
        let best = dirs
            .flatten()
            .map(|d| d.path().join(CLIENT_PROCESS))
            .filter(|p| p.is_file())
            .filter_map(|p| Some((std::fs::metadata(&p).ok()?.modified().ok()?, p)))
            .max_by_key(|(t, _)| *t);
        if let Some((_, p)) = best {
            return Some(p);
        }
    }
    None
}

/// What Windows opens `roblox-player:` links with, and which client a
/// direct launch would use.
pub fn detect() -> LauncherInfo {
    let command = imp::handler_command();
    let kind = command.as_deref().map(kind_of).unwrap_or(LauncherKind::None);
    let client = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .and_then(|l| newest_client(&version_roots(&l, command.as_deref())))
        .map(|p| p.display().to_string());
    LauncherInfo { kind, command, client }
}

/// Start the client directly with a `roblox-player:` link. Returns its pid.
pub fn launch_direct(client: &Path, uri: &str) -> std::io::Result<u32> {
    let mut cmd = std::process::Command::new(client);
    cmd.arg(uri);
    if let Some(dir) = client.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn().map(|c| c.id())
}

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, RRF_RT_REG_SZ};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn read_default(root: HKEY, key: &str) -> Option<String> {
        let key = wide(key);
        let mut buf = vec![0u16; 1024];
        let mut bytes = (buf.len() * 2) as u32;
        let rc = unsafe {
            RegGetValueW(
                root,
                key.as_ptr(),
                std::ptr::null(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr().cast(),
                &mut bytes,
            )
        };
        if rc != ERROR_SUCCESS {
            return None;
        }
        let len = (bytes as usize / 2).saturating_sub(1).min(buf.len());
        let s = String::from_utf16_lossy(&buf[..len]);
        let s = s.trim_end_matches('\0').trim().to_string();
        (!s.is_empty()).then_some(s)
    }

    pub fn handler_command() -> Option<String> {
        const KEY: &str = r"roblox-player\shell\open\command";
        read_default(HKEY_CURRENT_USER, &format!(r"Software\Classes\{KEY}")).or_else(|| read_default(HKEY_CLASSES_ROOT, KEY))
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn handler_command() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_launchers() {
        let off = r#""C:\Users\A\AppData\Local\Roblox\Versions\version-abc\RobloxPlayerBeta.exe" %1"#;
        assert_eq!(kind_of(off), LauncherKind::Official);
        assert_eq!(kind_of(r#""C:\Users\A\AppData\Local\Bloxstrap\Bloxstrap.exe" -player "%1""#), LauncherKind::Bloxstrap);
        assert_eq!(kind_of(r#""C:\Users\A\AppData\Local\Fishstrap\Fishstrap.exe" -player "%1""#), LauncherKind::Fishstrap);
        assert_eq!(kind_of(r#""D:\Tools\Other.exe" "%1""#), LauncherKind::Other);
        assert_eq!(kind_of(""), LauncherKind::None);
    }

    #[test]
    fn finds_the_exe_in_a_command() {
        assert_eq!(
            exe_of(r#""C:\a b\Fishstrap.exe" -player "%1""#),
            Some(PathBuf::from(r"C:\a b\Fishstrap.exe"))
        );
        assert_eq!(exe_of(r"C:\x\RobloxPlayerBeta.exe %1"), Some(PathBuf::from(r"C:\x\RobloxPlayerBeta.exe")));
        assert_eq!(exe_of("nothing here"), None);
    }

    #[test]
    fn picks_the_launchers_own_client_first() {
        let tmp = std::env::temp_dir().join(format!("irish-player-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let fish = tmp.join("Fishstrap");
        let official = tmp.join("Roblox").join("Versions").join("version-1");
        std::fs::create_dir_all(fish.join("Versions").join("version-2")).unwrap();
        std::fs::create_dir_all(&official).unwrap();
        std::fs::write(fish.join("Versions").join("version-2").join(CLIENT_PROCESS), b"").unwrap();
        std::fs::write(official.join(CLIENT_PROCESS), b"").unwrap();

        let cmd = format!("\"{}\" -player \"%1\"", fish.join("Fishstrap.exe").display());
        let roots = version_roots(&tmp, Some(&cmd));
        let got = newest_client(&roots).unwrap();
        assert!(got.starts_with(&fish), "{got:?}");

        let roots = version_roots(&tmp, None);
        // With no launcher registered, the Fishstrap folder is still first.
        assert!(newest_client(&roots).unwrap().starts_with(&fish));
        std::fs::remove_dir_all(&tmp).unwrap();
    }
}
