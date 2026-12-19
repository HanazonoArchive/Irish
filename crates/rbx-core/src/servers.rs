//! Public server list for a place, from Roblox's games API.
//!
//! Roblox rate-limits this endpoint hard, especially for requests that are
//! not logged in. So: small pages, one request at a time with a gap, and
//! when Roblox says "slow down" (HTTP 429) we stop sending anything until
//! the wait is over. Sending more while blocked only extends the block.

use serde::{Deserialize, Serialize};
use std::future::Future;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const API: &str = "https://games.roblox.com/v1/games";

/// Servers per request. Small pages, one at a time, look like a normal user.
pub const PAGE_SIZE: u32 = 50;

/// Minimum time between any two server-list requests from this app.
const MIN_GAP: Duration = Duration::from_millis(1200);

/// Wait used when Roblox doesn't say how long; doubles on repeat, capped.
const BASE_COOLDOWN: u64 = 30;
const MAX_COOLDOWN: u64 = 180;

/// Waits so requests go out one at a time, spaced apart.
pub async fn pace() {
    static NEXT: tokio::sync::Mutex<Option<tokio::time::Instant>> = tokio::sync::Mutex::const_new(None);
    let mut next = NEXT.lock().await;
    if let Some(t) = *next {
        if t > tokio::time::Instant::now() {
            tokio::time::sleep_until(t).await;
        }
    }
    *next = Some(tokio::time::Instant::now() + MIN_GAP);
}

struct Cooldown {
    until: Option<Instant>,
    strikes: u32,
}

static COOLDOWN: Mutex<Cooldown> = Mutex::new(Cooldown { until: None, strikes: 0 });

/// Seconds left before Irish may ask Roblox for servers again, if any.
pub fn cooldown_left() -> Option<u64> {
    let c = COOLDOWN.lock().unwrap();
    let left = c.until?.checked_duration_since(Instant::now())?;
    Some(left.as_secs().max(1))
}

/// Record a 429. Returns how many seconds Irish will now wait.
pub fn note_rate_limited(retry_after: Option<u64>) -> u64 {
    let mut c = COOLDOWN.lock().unwrap();
    c.strikes = c.strikes.saturating_add(1);
    let doubled = BASE_COOLDOWN.saturating_mul(1 << (c.strikes - 1).min(3));
    let secs = retry_after.filter(|s| *s > 0).unwrap_or(doubled).clamp(5, MAX_COOLDOWN);
    c.until = Some(Instant::now() + Duration::from_secs(secs));
    secs
}

/// A request went through: forget earlier strikes.
pub fn note_ok() {
    let mut c = COOLDOWN.lock().unwrap();
    c.strikes = 0;
    c.until = None;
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
    /// Message format is read by the UI: keep "in N s".
    #[error("Roblox asked Irish to slow down. Trying again is possible in {0} s.")]
    RateLimited(u64),
    #[error("request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("{0}")]
    Other(String),
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("rbx-hub/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(15))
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

/// Turn a raw HTTP answer into a page, handling 429 and errors the same way
/// whether the request went out directly or through an account's tab.
pub fn page_from_response(status: u16, retry_after: Option<&str>, body: &str) -> Result<ServerPage, ServerError> {
    if status == 429 {
        let secs = note_rate_limited(retry_after.and_then(|s| s.trim().parse().ok()));
        return Err(ServerError::RateLimited(secs));
    }
    if !(200..300).contains(&status) {
        return Err(ServerError::Other(format!("Roblox answered {status}")));
    }
    note_ok();
    serde_json::from_str(body).map_err(|e| ServerError::Other(format!("unexpected answer: {e}")))
}

/// Wait for our turn, or fail fast if Roblox asked us to wait.
pub async fn before_request() -> Result<(), ServerError> {
    if let Some(left) = cooldown_left() {
        return Err(ServerError::RateLimited(left));
    }
    pace().await;
    // The cooldown may have started while we waited for our turn.
    match cooldown_left() {
        Some(left) => Err(ServerError::RateLimited(left)),
        None => Ok(()),
    }
}

/// One page straight from the API (not logged in).
pub async fn fetch_page_direct(
    client: &reqwest::Client,
    url: &str,
) -> Result<ServerPage, ServerError> {
    before_request().await?;
    let res = client.get(url).send().await?;
    let status = res.status().as_u16();
    let retry = res
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let body = res.text().await?;
    page_from_response(status, retry.as_deref(), &body)
}

/// One page of public, non-full servers, most players first.
pub async fn public_servers(
    client: &reqwest::Client,
    place_id: u64,
    cursor: Option<&str>,
) -> Result<ServerPage, ServerError> {
    fetch_page_direct(client, &servers_url(place_id, cursor, true)).await
}

/// One page of public, non-full servers, in the chosen order.
pub async fn public_servers_sorted(
    client: &reqwest::Client,
    place_id: u64,
    cursor: Option<&str>,
    ascending: bool,
) -> Result<ServerPage, ServerError> {
    fetch_page_direct(client, &servers_url_sorted(place_id, cursor, true, ascending)).await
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
/// cheapest honest check. `fetch` gets one page for a cursor (the caller
/// decides whether that goes direct or through an account). After
/// `max_pages` pages, the ones not found yet are `Unknown`.
pub async fn check_servers_with<F, Fut>(job_ids: &[String], max_pages: usize, mut fetch: F) -> Vec<ServerCheck>
where
    F: FnMut(Option<String>) -> Fut,
    Fut: Future<Output = Result<ServerPage, ServerError>>,
{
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
        let page = match fetch(cursor.clone()).await {
            Ok(p) => p,
            Err(_) => break,
        };
        for s in &page.data {
            if let Some(i) = pending.iter().position(|id| id.eq_ignore_ascii_case(&s.id)) {
                out.push(ServerCheck {
                    id: pending.swap_remove(i),
                    status: ServerStatus::Alive { playing: s.playing, max_players: s.max_players, ping: s.ping },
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
        assert!(url.contains("limit=50"));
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

    #[test]
    fn rate_limit_cooldown() {
        // Uses the shared cooldown, so everything about it is in one test.
        note_ok();
        let e = page_from_response(429, Some("12"), "").unwrap_err();
        assert!(matches!(e, ServerError::RateLimited(12)));
        assert!(cooldown_left().is_some());
        assert!(e.to_string().contains("in 12 s"));
        // Without Retry-After the wait doubles on repeated strikes.
        let second = note_rate_limited(None);
        assert_eq!(second, 60);
        let ok = page_from_response(200, None, r#"{"data":[]}"#).unwrap();
        assert!(ok.data.is_empty());
        assert!(cooldown_left().is_none());
    }

    #[tokio::test]
    async fn check_stops_at_end_of_list() {
        let ids = vec!["a".to_string(), "b".to_string()];
        let res = check_servers_with(&ids, 5, |_c| async {
            Ok(ServerPage {
                previous_page_cursor: None,
                next_page_cursor: None,
                data: vec![Server { id: "A".into(), max_players: 6, playing: 2, fps: None, ping: Some(30) }],
            })
        })
        .await;
        let a = res.iter().find(|r| r.id == "a").unwrap();
        let b = res.iter().find(|r| r.id == "b").unwrap();
        assert!(matches!(a.status, ServerStatus::Alive { .. }));
        assert!(matches!(b.status, ServerStatus::Gone));
    }
}
