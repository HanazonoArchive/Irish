//! Helpers for joining a specific server.
//!
//! We never build a `roblox-player:` URI ourselves, because that needs an
//! auth ticket made from the account's login cookie. Instead the account's
//! own webview opens the join URL, roblox.com makes the ticket in that
//! session, and we only pass the resulting URI on to Windows.

/// Page that starts a join into one exact server.
pub fn join_url(place_id: u64, job_id: &str) -> Result<String, String> {
    if place_id == 0 {
        return Err("Place ID must be a positive number".into());
    }
    if !is_job_id(job_id) {
        return Err("Job ID must be a full 36-character server ID".into());
    }
    Ok(format!(
        "https://www.roblox.com/games/start?placeId={place_id}&gameInstanceId={job_id}"
    ))
}

/// True for a UUID such as `6b1e5c1a-0000-4000-8000-000000000001`.
pub fn is_job_id(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

/// URI scheme the desktop client is launched with.
pub fn is_player_uri(scheme: &str) -> bool {
    scheme.eq_ignore_ascii_case("roblox-player")
}

/// Account names are used in window labels and folder names, so keep them plain.
pub fn is_valid_account_name(s: &str) -> bool {
    (1..=32).contains(&s.len())
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_ids() {
        assert!(is_job_id("6b1e5c1a-0000-4000-8000-000000000001"));
        assert!(!is_job_id("27eb-4606"));
        assert!(!is_job_id("6b1e5c1a-0000-4000-8000-00000000000&"));
    }

    #[test]
    fn builds_join_url() {
        let u = join_url(606849621, "6b1e5c1a-0000-4000-8000-000000000001").unwrap();
        assert!(u.contains("placeId=606849621&gameInstanceId=6b1e5c1a"));
        assert!(join_url(0, "x").is_err());
    }

    #[test]
    fn account_names() {
        assert!(is_valid_account_name("main_alt-2"));
        assert!(!is_valid_account_name("../evil"));
        assert!(!is_valid_account_name(""));
    }
}
