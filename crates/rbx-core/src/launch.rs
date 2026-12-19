//! Helpers for joining a specific server.
//!
//! Joining must carry the chosen account's login. Roblox's newer
//! `roblox://experiences/start` links carry none: the Roblox app then joins
//! as whoever the app itself is logged into. So Irish asks roblox.com for a
//! one-time login ticket from inside that account's own page (the cookie
//! never leaves it) and builds the older `roblox-player:` link, which carries
//! the ticket. The link is handed to Windows and never logged or stored.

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

/// Percent-encode like JavaScript's encodeURIComponent.
pub fn encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// A login ticket as roblox.com returns it: long, URL-safe-ish text.
pub fn is_ticket(t: &str) -> bool {
    (20..=8192).contains(&t.len())
        && t.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'=' | b'_' | b'-' | b'.'))
}

/// The `roblox-player:` launch link for one account, place and (optionally)
/// exact server. `tracker` is any browser-tracker number; `now_ms` the time.
pub fn player_uri(ticket: &str, place_id: u64, job_id: Option<&str>, tracker: u64, now_ms: u128) -> String {
    let launcher = match job_id {
        Some(job) => format!(
            "https://www.roblox.com/Game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId={tracker}\
             &placeId={place_id}&gameId={job}&isPlayTogetherGame=false"
        ),
        None => format!(
            "https://www.roblox.com/Game/PlaceLauncher.ashx?request=RequestGame&browserTrackerId={tracker}\
             &placeId={place_id}&isPlayTogetherGame=false"
        ),
    };
    format!(
        "roblox-player:1+launchmode:play+gameinfo:{ticket}+launchtime:{now_ms}+placelauncherurl:{}\
         +browsertrackerid:{tracker}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp",
        encode_component(&launcher)
    )
}

/// Place and server from a `roblox://experiences/start?placeId=…&gameInstanceId=…`
/// (or `roblox://placeId=…`) link, so it can be re-launched with a ticket.
pub fn parse_app_link(uri: &str) -> Option<(u64, Option<String>)> {
    let lower = uri.to_ascii_lowercase();
    if !lower.starts_with("roblox:") || lower.starts_with("roblox-player:") {
        return None;
    }
    let query = uri.split_once('?').map(|(_, q)| q).unwrap_or_else(|| uri.trim_start_matches("roblox://"));
    let mut place = None;
    let mut job = None;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        match k.to_ascii_lowercase().as_str() {
            "placeid" => place = v.parse::<u64>().ok(),
            "gameinstanceid" if is_job_id(v) => job = Some(v.to_string()),
            _ => {}
        }
    }
    place.filter(|p| *p > 0).map(|p| (p, job))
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
    fn launch_link() {
        let uri = player_uri("ABC123+/=ticketticketticket", 13822889, Some("6b1e5c1a-0000-4000-8000-000000000001"), 123456789012, 1700000000000);
        assert!(uri.starts_with("roblox-player:1+launchmode:play+gameinfo:ABC123+/=ticketticketticket+launchtime:1700000000000+placelauncherurl:https%3A%2F%2Fwww.roblox.com%2FGame%2FPlaceLauncher.ashx%3Frequest%3DRequestGameJob%26browserTrackerId%3D123456789012%26placeId%3D13822889%26gameId%3D6b1e5c1a-0000-4000-8000-000000000001"));
        assert!(uri.contains("+browsertrackerid:123456789012+"));
        assert!(player_uri("t".repeat(30).as_str(), 1, None, 1, 1).contains("RequestGame%26"));
        assert!(is_ticket(&"a".repeat(40)));
        assert!(!is_ticket("short"));
        assert!(!is_ticket(&format!("{}+evil:x", "a".repeat(30))));
    }

    #[test]
    fn app_links() {
        assert_eq!(
            parse_app_link("roblox://experiences/start?placeId=13822889&gameInstanceId=6b1e5c1a-0000-4000-8000-000000000001"),
            Some((13822889, Some("6b1e5c1a-0000-4000-8000-000000000001".into())))
        );
        assert_eq!(parse_app_link("roblox://placeId=606849621&launchData=x"), Some((606849621, None)));
        assert_eq!(parse_app_link("roblox-player:1+launchmode:play"), None);
        assert_eq!(parse_app_link("roblox://experiences/start"), None);
    }

    #[test]
    fn account_names() {
        assert!(is_valid_account_name("main_alt-2"));
        assert!(!is_valid_account_name("../evil"));
        assert!(!is_valid_account_name(""));
    }
}
