//! Saved accounts: who each profile folder is logged in as, and its color.
//!
//! Each account has a private `id` (its profile folder name). Users only
//! ever see the Roblox name. Stored in `accounts.json` next to `profiles\`.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Distinct colors that read well on the dark theme, one per account.
pub const PALETTE: [&str; 10] = [
    "#f472b6", "#38bdf8", "#34d399", "#fbbf24", "#fb923c", "#a78bfa", "#2dd4bf", "#f87171", "#60a5fa", "#e879f9",
];

/// A folder with this file is a sign-in still in progress (or abandoned).
const PENDING_MARKER: &str = ".irish-pending";
/// A removed account whose folder couldn't be deleted yet.
const REMOVED_MARKER: &str = ".irish-removed";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub user_id: Option<u64>,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub color: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub id: u64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub display_name: String,
}

pub struct Store {
    pub profiles: PathBuf,
    file: PathBuf,
    lock: Mutex<()>,
}

impl Store {
    pub fn new(root: &Path) -> std::io::Result<Self> {
        let profiles = root.join("profiles");
        std::fs::create_dir_all(&profiles)?;
        let s = Store { profiles, file: root.join("accounts.json"), lock: Mutex::new(()) };
        s.clean_abandoned_sign_ins();
        Ok(s)
    }

    fn read(&self) -> Vec<Account> {
        std::fs::read_to_string(&self.file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn write(&self, list: &[Account]) -> Result<(), String> {
        let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
        let tmp = self.file.with_extension("json.tmp");
        std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.file).map_err(|e| e.to_string())
    }

    fn next_color(list: &[Account]) -> String {
        PALETTE
            .iter()
            .find(|c| !list.iter().any(|a| a.color == **c))
            .unwrap_or(&PALETTE[list.len() % PALETTE.len()])
            .to_string()
    }

    /// Saved accounts plus any older profile folders that predate this file.
    pub fn list(&self) -> Vec<Account> {
        let _g = self.lock.lock().unwrap();
        let mut list = self.read();
        let mut changed = false;
        if let Ok(entries) = std::fs::read_dir(&self.profiles) {
            let mut dirs: Vec<String> = entries
                .filter_map(|e| e.ok())
                .filter(|e| e.path().is_dir() && !is_marked(&e.path()))
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|n| rbx_core::launch::is_valid_account_name(n))
                .collect();
            dirs.sort();
            for d in dirs {
                if !list.iter().any(|a| a.id == d) {
                    let color = Self::next_color(&list);
                    list.push(Account { id: d, user_id: None, username: None, display_name: None, color });
                    changed = true;
                }
            }
        }
        // Drop entries whose folder is gone.
        let before = list.len();
        list.retain(|a| self.profiles.join(&a.id).is_dir());
        if changed || list.len() != before {
            let _ = self.write(&list);
        }
        list
    }

    pub fn get(&self, id: &str) -> Option<Account> {
        self.list().into_iter().find(|a| a.id == id)
    }

    /// Account already saved for this Roblox user, if any.
    pub fn find_user(&self, user_id: u64) -> Option<Account> {
        self.list().into_iter().find(|a| a.user_id == Some(user_id))
    }

    /// Record who a profile is logged in as (adds it if new).
    pub fn set_identity(&self, id: &str, who: &Identity) -> Result<Account, String> {
        let _g = self.lock.lock().unwrap();
        let _ = std::fs::remove_file(self.profiles.join(id).join(PENDING_MARKER));
        let mut list = self.read();
        let display = if who.display_name.is_empty() { who.name.clone() } else { who.display_name.clone() };
        let acc = if let Some(a) = list.iter_mut().find(|a| a.id == id) {
            a.user_id = Some(who.id);
            a.username = Some(who.name.clone());
            a.display_name = Some(display);
            a.clone()
        } else {
            let a = Account {
                id: id.to_string(),
                user_id: Some(who.id),
                username: Some(who.name.clone()),
                display_name: Some(display),
                color: Self::next_color(&list),
            };
            list.push(a.clone());
            a
        };
        self.write(&list)?;
        Ok(acc)
    }

    /// Give an account a colour (an imported account keeps its old one).
    pub fn set_color(&self, id: &str, color: &str) -> Result<(), String> {
        let ok = color.len() == 7 && color.starts_with('#') && color[1..].chars().all(|c| c.is_ascii_hexdigit());
        if !ok {
            return Ok(());
        }
        let _g = self.lock.lock().unwrap();
        let mut list = self.read();
        if let Some(a) = list.iter_mut().find(|a| a.id == id) {
            a.color = color.to_string();
        }
        self.write(&list)
    }

    pub fn forget(&self, id: &str) -> Result<(), String> {
        let _g = self.lock.lock().unwrap();
        let mut list = self.read();
        list.retain(|a| a.id != id);
        self.write(&list)
    }

    /// Mark a folder as removed, so it's never listed again even if it
    /// can't be deleted right away.
    pub fn mark_removed(&self, id: &str) {
        let dir = self.profiles.join(id);
        if dir.is_dir() {
            let _ = std::fs::write(dir.join(REMOVED_MARKER), b"");
        }
    }

    /// Make an empty profile folder for a sign-in in progress.
    pub fn new_pending(&self) -> Result<String, String> {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        // Several sign-ins (an import) can start in the same millisecond.
        let mut n = stamp;
        while self.profiles.join(format!("p{n:x}")).exists() {
            n += 1;
        }
        let id = format!("p{n:x}");
        let dir = self.profiles.join(&id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::write(dir.join(PENDING_MARKER), b"").map_err(|e| e.to_string())?;
        Ok(id)
    }

    fn clean_abandoned_sign_ins(&self) {
        if let Ok(entries) = std::fs::read_dir(&self.profiles) {
            for e in entries.filter_map(|e| e.ok()) {
                if is_marked(&e.path()) {
                    let _ = std::fs::remove_dir_all(e.path());
                }
            }
        }
    }
}

fn is_marked(dir: &Path) -> bool {
    dir.join(PENDING_MARKER).exists() || dir.join(REMOVED_MARKER).exists()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_and_colors() {
        let root = std::env::temp_dir().join(format!("irish-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let s = Store::new(&root).unwrap();
        std::fs::create_dir_all(s.profiles.join("main")).unwrap();
        let p = s.new_pending().unwrap();

        // Legacy folder shows up; pending one does not.
        let l = s.list();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].id, "main");

        let a = s.set_identity(&p, &Identity { id: 42, name: "bob".into(), display_name: "".into() }).unwrap();
        assert_eq!(a.display_name.as_deref(), Some("bob"));
        assert_ne!(a.color, l[0].color);
        assert_eq!(s.list().len(), 2);
        assert!(s.find_user(42).is_some());

        // A removed account whose folder is still there isn't listed again.
        std::fs::create_dir_all(s.profiles.join("gone")).unwrap();
        assert_eq!(s.list().len(), 3);
        s.mark_removed("gone");
        s.forget("gone").unwrap();
        assert_eq!(s.list().len(), 2);
        assert!(Store::new(&root).unwrap().list().iter().all(|a| a.id != "gone"));
        assert!(!s.profiles.join("gone").exists(), "cleaned at the next start");

        s.forget(&p).unwrap();
        std::fs::remove_dir_all(s.profiles.join(&p)).unwrap();
        assert_eq!(s.list().len(), 1);
        let _ = std::fs::remove_dir_all(&root);
    }
}
