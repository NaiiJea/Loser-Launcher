use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::LauncherResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    pub ip: String,
    pub online: bool,
    pub hostname: Option<String>,
    pub motd: Option<String>,
    pub players_online: u64,
    pub players_max: u64,
    pub version: Option<String>,
    pub icon: Option<String>,
}

pub async fn fetch_server_status(client: &reqwest::Client, ip: &str) -> LauncherResult<ServerStatus> {
    let cleaned = ip.trim();
    if cleaned.is_empty() {
        return Ok(ServerStatus {
            ip: String::new(),
            online: false,
            hostname: None,
            motd: Some("Enter a server address".into()),
            players_online: 0,
            players_max: 0,
            version: None,
            icon: None,
        });
    }

    let url = format!("https://api.mcsrvstat.us/3/{}", urlencoding::encode(cleaned));
    let data: Value = client
        .get(&url)
        .header("User-Agent", "LoserLauncher/0.1.0")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let motd = data
        .get("motd")
        .and_then(|m| m.get("clean"))
        .and_then(|c| c.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join(" ")
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty());

    Ok(ServerStatus {
        ip: cleaned.to_string(),
        online: data.get("online").and_then(|v| v.as_bool()).unwrap_or(false),
        hostname: data
            .get("hostname")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        motd,
        players_online: data
            .get("players")
            .and_then(|p| p.get("online"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        players_max: data
            .get("players")
            .and_then(|p| p.get("max"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        version: data
            .get("version")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        icon: data
            .get("icon")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
    })
}
