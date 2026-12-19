//! Public server list for a place, from Roblox's games API.

use serde::{Deserialize, Serialize};

const API: &str = "https://games.roblox.com/v1/games";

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

pub fn servers_url(place_id: u64, cursor: Option<&str>) -> String {
    let mut url =
        format!("{API}/{place_id}/servers/Public?sortOrder=Desc&excludeFullGames=true&limit=100");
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
    let res = client.get(servers_url(place_id, cursor)).send().await?;
    if res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ServerError::RateLimited);
    }
    Ok(res.error_for_status()?.json().await?)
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
        let url = servers_url(1, Some("a+b/c="));
        assert!(url.ends_with("&cursor=a%2Bb%2Fc%3D"));
    }
}
