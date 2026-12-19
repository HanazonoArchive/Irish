//! Public server list for a place, from Roblox's games API.

use serde::{Deserialize, Serialize};

const API: &str = "https://games.roblox.com/v1/games";

/// Servers per request. Small pages, one at a time, look like a normal user.
pub const PAGE_SIZE: u32 = 50;

/// Minimum time between any two requests to Roblox from this app.
const MIN_GAP: std::time::Duration = std::time::Duration::from_millis(600);

/// Waits so requests to Roblox go out one at a time, spaced apart.
pub async fn pace() {
    static NEXT: tokio::sync::Mutex<Option<tokio::time::Instant>> = tokio::sync::Mutex::const_new(None);
    let mut next = NEXT.lock().await;
    let now = tokio::time::Instant::now();
    if let Some(t) = *next {
        if t > now {
            tokio::time::sleep_until(t).await;
        }
    }
    *next = Some(tokio::time::Instant::now() + MIN_GAP);
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    /// Job ID (a UUID). This is what you join.
    pub id: String,
    #[serde(default)]
    pub max_players: u32,
    #[serde(default)]
    pub playing: u32,
    #[serde(default)]
    pub fps: Option<f64>,
    #[serde(default)]
    pub ping: Option<u32>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPage {
    #[serde(default)]
    pub previous_page_cursor: Option<String>,
    #[serde(default)]
    pub next_page_cursor: Option<String>,
    #[serde(default)]
    pub data: Vec<Server>,
}

#[derive(Debug, thiserror::Error)]
pub enum ServerError {
    #[error("Roblox is rate limiting us. Wait a few seconds and try again.")]
    RateLimited,
    #[error("request failed: {0}")]
    Http(#[from] reqwest::Error),
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("rbx-hub/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .expect("static client config")
}

pub fn servers_url(place_id: u64, cursor: Option<&str>, exclude_full: bool) -> String {
    servers_url_sorted(place_id, cursor, exclude_full, false)
}

/// `ascending` = fewest players first (Roblox sorts server-side).
pub fn servers_url_sorted(place_id: u64, cursor: Option<&str>, exclude_full: bool, ascending: bool) -> String {
    let order = if ascending { "Asc" } else { "Desc" };
    let mut url = format!(
        "{API}/{place_id}/servers/Public?sortOrder={order}&excludeFullGames={exclude_full}&limit={PAGE_SIZE}"
    );
    if let Some(c) = cursor.filter(|c| !c.is_empty()) {
        url.push_str("&cursor=");
        // Cursors are base64-like; encode the characters that matter in a query.
        for ch in c.chars() {
            match ch {
                '+' => url.push_str("%2B"),
                '/' => url.push_str("%2F"),
                '=' => url.push_str("%3D"),
                '&' => url.push_str("%26"),
                _ => url.push(ch),
            }
        }
    }
    url
}

/// One page of public, non-full servers, most players first.
pub async fn public_servers(
    client: &reqwest::Client,
    place_id: u64,
    cursor: Option<&str>,
) -> Result<ServerPage, ServerError> {
    fetch_page(client, place_id, cursor, true).await
}

/// One page of public, non-full servers, in the chosen order.
pub async fn public_servers_sorted(
    client: &reqwest::Client,
    place_id: u64,
    cursor: Option<&str>,
    ascending: bool,
) -> Result<ServerPage, ServerError> {
    pace().await;
    let res = client
        .get(servers_url_sorted(place_id, cursor, true, ascending))
        .send()
        .await?;
    if res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ServerError::RateLimited);
    }
    Ok(res.error_for_status()?.json().await?)
}

async fn fetch_page(
    client: &reqwest::Client,
    place_id: u64,
    cursor: Option<&str>,
    exclude_full: bool,
) -> Result<ServerPage, ServerError> {
    pace().await;
    let res = client.get(servers_url(place_id, cursor, exclude_full)).send().await?;
    if res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ServerError::RateLimited);
    }
    Ok(res.error_for_status()?.json().await?)
}

/// What we know about a watched server after a check.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "status")]
pub enum ServerStatus {
    /// Still in the public list (full servers included).
    Alive { playing: u32, max_players: u32, ping: Option<u32> },
    /// We read the whole public list and it was not there: the server ended.
    Gone,
    /// We stopped before the end of the list (page limit or rate limit).
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerCheck {
    pub id: String,
    #[serde(flatten)]
    pub status: ServerStatus,
}

/// Check whether these Job IDs are still running by reading the public list,
/// full servers included, until all are found or the list ends.
///
/// Roblox has no public "is this server alive" endpoint, so this is the
/// cheapest honest check. Requests are paced by [`pace`]. Big games have thousands of servers; after
/// `max_pages` pages the ones not yet found are reported as `Unknown`.
pub async fn check_servers(
    client: &reqwest::Client,
    place_id: u64,
    job_ids: &[String],
    max_pages: usize,
) -> Vec<ServerCheck> {
    let mut pending: Vec<String> = job_ids.to_vec();
    pending.sort();
    pending.dedup();
    let mut out = Vec::with_capacity(pending.len());
    let mut cursor: Option<String> = None;
    let mut reached_end = false;

    for _ in 0..max_pages {
        if pending.is_empty() {
            break;
        }
        let page = match fetch_page(client, place_id, cursor.as_deref(), false).await {
            Ok(p) => p,
            Err(_) => break,
        };
        for s in &page.data {
            if let Some(i) = pending.iter().position(|id| id.eq_ignore_ascii_case(&s.id)) {
                out.push(ServerCheck {
                    id: pending.swap_remove(i),
                    status: ServerStatus::Alive {
                        playing: s.playing,
                        max_players: s.max_players,
                        ping: s.ping,
                    },
                });
            }
        }
        match page.next_page_cursor.filter(|c| !c.is_empty()) {
            Some(c) => cursor = Some(c),
            None => {
                reached_end = true;
                break;
            }
        }
    }

    let rest = if reached_end { ServerStatus::Gone } else { ServerStatus::Unknown };
    out.extend(pending.into_iter().map(|id| ServerCheck { id, status: rest.clone() }));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_api_shape() {
        let body = r#"{"previousPageCursor":null,"nextPageCursor":"abc+/=",
            "data":[{"id":"6b1e5c1a-0000-4000-8000-000000000001","maxPlayers":30,
            "playing":12,"playerTokens":[],"players":[],"fps":59.9,"ping":87}]}"#;
        let page: ServerPage = serde_json::from_str(body).unwrap();
        assert_eq!(page.data.len(), 1);
        assert_eq!(page.data[0].playing, 12);
        assert_eq!(page.data[0].ping, Some(87));
    }

    #[test]
    fn encodes_cursor() {
        let url = servers_url(1, Some("a+b/c="), true);
        assert!(url.ends_with("&cursor=a%2Bb%2Fc%3D"));
        assert!(servers_url(1, None, false).contains("excludeFullGames=false"));
        assert!(servers_url_sorted(1, None, true, true).contains("sortOrder=Asc"));
    }

    #[test]
    fn status_json_shape() {
        let c = ServerCheck {
            id: "x".into(),
            status: ServerStatus::Alive { playing: 3, max_players: 6, ping: Some(40) },
        };
        let v = serde_json::to_value(&c).unwrap();
        assert_eq!(v["status"], "alive");
        assert_eq!(v["maxPlayers"], 6);
        let g = serde_json::to_value(ServerCheck { id: "y".into(), status: ServerStatus::Gone }).unwrap();
        assert_eq!(g["status"], "gone");
    }
}
