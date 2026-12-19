//! Public (no login needed) lookups: game names/icons and avatar headshots.

use crate::servers::ServerError;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameInfo {
    pub place_id: u64,
    pub universe_id: u64,
    pub name: String,
    pub playing: Option<u64>,
    pub icon_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UniverseRes {
    universe_id: Option<u64>,
}

#[derive(Deserialize)]
struct GamesRes {
    #[serde(default)]
    data: Vec<GameRow>,
}

#[derive(Deserialize)]
struct GameRow {
    id: u64,
    name: String,
    #[serde(default)]
    playing: Option<u64>,
}

#[derive(Deserialize)]
struct ThumbRes {
    #[serde(default)]
    data: Vec<ThumbRow>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThumbRow {
    target_id: u64,
    #[serde(default)]
    state: String,
    #[serde(default)]
    image_url: Option<String>,
}

async fn get_json<T: for<'de> Deserialize<'de>>(client: &reqwest::Client, url: &str) -> Result<T, ServerError> {
    // Names, icons and avatars are a different Roblox service with its own
    // limit, so they don't share the server list's cooldown.
    let res = client.get(url).send().await?;
    if res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(ServerError::Other("Roblox is busy, try again shortly".into()));
    }
    Ok(res.error_for_status()?.json().await?)
}

fn join_ids(ids: &[u64]) -> String {
    ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
}

/// Name, player count and icon for a place. `Ok(None)` if the place doesn't exist.
pub async fn game_info(client: &reqwest::Client, place_id: u64) -> Result<Option<GameInfo>, ServerError> {
    let uni: UniverseRes = get_json(
        client,
        &format!("https://apis.roblox.com/universes/v1/places/{place_id}/universe"),
    )
    .await?;
    let Some(universe_id) = uni.universe_id else { return Ok(None) };

    let games: GamesRes =
        get_json(client, &format!("https://games.roblox.com/v1/games?universeIds={universe_id}")).await?;
    let Some(g) = games.data.into_iter().find(|g| g.id == universe_id) else { return Ok(None) };

    let icon_url = get_json::<ThumbRes>(
        client,
        &format!(
            "https://thumbnails.roblox.com/v1/games/icons?universeIds={universe_id}&returnPolicy=PlaceHolder&size=50x50&format=Png&isCircular=false"
        ),
    )
    .await
    .ok()
    .and_then(|t| t.data.into_iter().find(|r| r.state == "Completed"))
    .and_then(|r| r.image_url);

    Ok(Some(GameInfo { place_id, universe_id, name: g.name, playing: g.playing, icon_url }))
}

/// Headshot image URLs for users, keyed by user ID.
pub async fn avatars(client: &reqwest::Client, user_ids: &[u64]) -> Result<HashMap<u64, String>, ServerError> {
    let mut out = HashMap::new();
    for chunk in user_ids.chunks(100) {
        let t: ThumbRes = get_json(
            client,
            &format!(
                "https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds={}&size=48x48&format=Png&isCircular=true",
                join_ids(chunk)
            ),
        )
        .await?;
        for r in t.data {
            if let (true, Some(url)) = (r.state == "Completed", r.image_url) {
                out.insert(r.target_id, url);
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_thumbs() {
        let t: ThumbRes = serde_json::from_str(
            r#"{"data":[{"targetId":5,"state":"Completed","imageUrl":"https://tr.rbxcdn.com/x/48/48/AvatarHeadshot/Png"}]}"#,
        )
        .unwrap();
        assert_eq!(t.data[0].target_id, 5);
        assert_eq!(join_ids(&[1, 2, 3]), "1,2,3");
    }
}
