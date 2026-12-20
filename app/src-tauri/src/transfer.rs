//! Account export and import files.
//!
//! An account in Irish is a WebView2 profile folder that roblox.com keeps
//! signed in with its cookies. Copying the folder isn't enough to move it:
//! WebView2 encrypts cookies with a key only this Windows user on this PC can
//! read. So an export file holds each account's roblox.com cookies instead,
//! and import puts them into a fresh profile.
//!
//! Those cookies are a login, so the file is always encrypted: AES-256-GCM
//! with a key derived from the password with Argon2id. Without the password
//! the file is useless; with it, it's as good as the accounts' passwords.
//!
//! Roblox's Account Session Protection can sign a session out when it's used
//! from a different place, so an import on another network or PC may need a
//! fresh sign-in; Irish then says so instead of keeping a dead account.

use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde::{Deserialize, Serialize};

pub const FORMAT: &str = "irish-accounts";
pub const EXTENSION: &str = "irish";

/// Argon2id settings: OWASP's recommended minimum (19 MiB, 2 passes).
const M_KIB: u32 = 19 * 1024;
const T: u32 = 2;
const P: u32 = 1;
/// The most memory an import may ask Argon2 for (256 MiB).
const MAX_M_KIB: u32 = 256 * 1024;
/// Bigger files aren't Irish exports.
pub const MAX_FILE_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedCookie {
    pub name: String,
    pub value: String,
    pub domain: Option<String>,
    pub path: Option<String>,
    /// Unix seconds; none for a session cookie.
    pub expires: Option<i64>,
    pub secure: bool,
    pub http_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExportedAccount {
    pub user_id: u64,
    pub username: String,
    pub display_name: String,
    pub color: String,
    pub cookies: Vec<SavedCookie>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Payload {
    /// Unix milliseconds.
    pub exported_at: u64,
    pub accounts: Vec<ExportedAccount>,
}

#[derive(Serialize, Deserialize)]
struct Kdf {
    name: String,
    m: u32,
    t: u32,
    p: u32,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    format: String,
    version: u32,
    /// Shown before the password is asked for; not secret.
    accounts: usize,
    kdf: Kdf,
    salt: String,
    nonce: String,
    data: String,
}

fn key(password: &str, salt: &[u8], m: u32, t: u32, p: u32) -> Result<[u8; 32], String> {
    let params = Params::new(m, t, p, Some(32)).map_err(|e| e.to_string())?;
    let mut out = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut out)
        .map_err(|e| e.to_string())?;
    Ok(out)
}

pub fn seal(payload: &Payload, password: &str) -> Result<String, String> {
    if password.chars().count() < 8 {
        return Err("Use a password of at least 8 characters.".into());
    }
    let mut salt = [0u8; 16];
    aes_gcm::aead::rand_core::RngCore::fill_bytes(&mut OsRng, &mut salt);
    let k = key(password, &salt, M_KIB, T, P)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&k));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let plain = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let data = cipher.encrypt(&nonce, plain.as_ref()).map_err(|_| "Encryption failed.".to_string())?;
    let env = Envelope {
        format: FORMAT.into(),
        version: 1,
        accounts: payload.accounts.len(),
        kdf: Kdf { name: "argon2id".into(), m: M_KIB, t: T, p: P },
        salt: B64.encode(salt),
        nonce: B64.encode(nonce),
        data: B64.encode(data),
    };
    serde_json::to_string_pretty(&env).map_err(|e| e.to_string())
}

/// How many accounts a file says it holds, without the password.
pub fn peek(file: &str) -> Result<usize, String> {
    Ok(envelope(file)?.accounts)
}

fn envelope(file: &str) -> Result<Envelope, String> {
    if file.len() > MAX_FILE_BYTES {
        return Err("This isn't an Irish accounts file (it's too big).".into());
    }
    let env: Envelope = serde_json::from_str(file).map_err(|_| "This isn't an Irish accounts file.".to_string())?;
    if env.format != FORMAT {
        return Err("This isn't an Irish accounts file.".into());
    }
    if env.version != 1 {
        return Err("This file was made by a newer Irish. Update Irish to import it.".into());
    }
    // Irish writes 19 MiB / 2 passes. Allow some headroom, but not enough
    // for a crafted file to tie up gigabytes of memory or minutes of CPU.
    if env.kdf.name != "argon2id" || env.kdf.m > MAX_M_KIB || env.kdf.t > 10 || env.kdf.p > 4 {
        return Err("This file's settings aren't supported.".into());
    }
    Ok(env)
}

pub fn open(file: &str, password: &str) -> Result<Payload, String> {
    let env = envelope(file)?;
    let bad = || "The file is damaged.".to_string();
    let salt = B64.decode(&env.salt).map_err(|_| bad())?;
    let nonce = B64.decode(&env.nonce).map_err(|_| bad())?;
    let data = B64.decode(&env.data).map_err(|_| bad())?;
    if nonce.len() != 12 {
        return Err(bad());
    }
    let k = key(password, &salt, env.kdf.m, env.kdf.t, env.kdf.p)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&k));
    let plain = cipher
        .decrypt(Nonce::from_slice(&nonce), data.as_ref())
        .map_err(|_| "Wrong password, or the file was changed.".to_string())?;
    serde_json::from_slice(&plain).map_err(|_| bad())
}

/// File name for an export, like `Irish accounts 2026-12-21 1430.irish`.
/// `stamp` is the PC's local date and time as the UI sends it
/// ("2026-12-21 1430"); anything else falls back to UTC from `now`.
/// `n` > 1 adds " (n)" so a second export in the same minute doesn't
/// overwrite the first.
pub fn file_name(stamp: Option<&str>, now: std::time::SystemTime, n: u32) -> String {
    let ok = |s: &str| {
        s.len() == 15 && s.chars().enumerate().all(|(i, c)| match i {
            4 | 7 => c == '-',
            10 => c == ' ',
            _ => c.is_ascii_digit(),
        })
    };
    let stamp = match stamp.filter(|s| ok(s)) {
        Some(s) => s.to_string(),
        None => {
            let secs = now.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
            let t = cookie::time::OffsetDateTime::from_unix_timestamp(secs).unwrap_or(cookie::time::OffsetDateTime::UNIX_EPOCH);
            format!("{:04}-{:02}-{:02} {:02}{:02}", t.year(), t.month() as u8, t.day(), t.hour(), t.minute())
        }
    };
    if n > 1 {
        format!("Irish accounts {stamp} ({n}).{EXTENSION}")
    } else {
        format!("Irish accounts {stamp}.{EXTENSION}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Payload {
        Payload {
            exported_at: 1,
            accounts: vec![ExportedAccount {
                user_id: 42,
                username: "a".into(),
                display_name: "A".into(),
                color: "#ff0000".into(),
                cookies: vec![SavedCookie {
                    name: ".ROBLOSECURITY".into(),
                    value: "secret".into(),
                    domain: Some(".roblox.com".into()),
                    path: Some("/".into()),
                    expires: Some(2_000_000_000),
                    secure: true,
                    http_only: true,
                }],
            }],
        }
    }

    #[test]
    fn round_trips_with_the_right_password() {
        let f = seal(&sample(), "correct horse").unwrap();
        assert!(!f.contains("secret"), "the cookie must not be readable in the file");
        assert_eq!(peek(&f).unwrap(), 1);
        assert_eq!(open(&f, "correct horse").unwrap(), sample());
    }

    #[test]
    fn refuses_a_wrong_password_and_short_passwords() {
        let f = seal(&sample(), "correct horse").unwrap();
        assert!(open(&f, "wrong horse").unwrap_err().contains("Wrong password"));
        assert!(seal(&sample(), "short").is_err());
    }

    #[test]
    fn detects_tampering_and_other_files() {
        let f = seal(&sample(), "correct horse").unwrap();
        let mut env: serde_json::Value = serde_json::from_str(&f).unwrap();
        let data = env["data"].as_str().unwrap().to_string();
        let mut raw = B64.decode(data).unwrap();
        raw[0] ^= 1;
        env["data"] = B64.encode(raw).into();
        assert!(open(&env.to_string(), "correct horse").is_err());
        assert!(open("{}", "x").is_err());
        assert!(open("not json", "x").is_err());
    }

    #[test]
    fn names_files_by_date() {
        let t = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_766_300_000);
        assert!(file_name(None, t, 1).starts_with("Irish accounts 2025-12-21"));
        assert!(file_name(None, t, 1).ends_with(".irish"));
        // The local time from the UI wins; a bad one falls back.
        assert_eq!(file_name(Some("2026-12-21 0210"), t, 1), "Irish accounts 2026-12-21 0210.irish");
        assert_eq!(file_name(Some("2026-12-21 0210"), t, 2), "Irish accounts 2026-12-21 0210 (2).irish");
        assert!(file_name(Some("../../evil"), t, 1).starts_with("Irish accounts 2025-12-21"));
    }

    #[test]
    fn refuses_files_that_ask_for_too_much() {
        let f = seal(&sample(), "correct horse").unwrap();
        let mut env: serde_json::Value = serde_json::from_str(&f).unwrap();
        env["kdf"]["m"] = (1024 * 1024).into();
        assert!(peek(&env.to_string()).unwrap_err().contains("settings"));
        assert!(peek(&" ".repeat(MAX_FILE_BYTES + 1)).is_err());
    }
}
