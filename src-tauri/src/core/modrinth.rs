use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::downloader::download_file_verified;
use crate::core::instances::{validate_safe_filename, InstalledMod};
use crate::error::{LauncherError, LauncherResult};

const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const USER_AGENT: &str = concat!(
    "LoserLauncher/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/NaiiJea/Loser-Launcher)"
);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthModHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub categories: Vec<String>,
    #[serde(default)]
    pub versions: Vec<String>,
    pub latest_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthSearchResponse {
    pub hits: Vec<ModrinthModHit>,
    pub total_hits: u64,
    pub offset: u64,
    pub limit: u64,
}

pub fn loader_query_candidates(loader: &str) -> Vec<Vec<String>> {
    let lower = loader.trim().to_lowercase();
    if lower.is_empty() || lower == "vanilla" {
        return vec![vec![]];
    }
    if lower == "ornithe" {
        return vec![
            vec!["ornithe".into()],
            vec!["ornithe".into(), "fabric".into()],
        ];
    }
    vec![vec![lower]]
}

pub fn sanitize_sort(sort: &str) -> &'static str {
    match sort.trim().to_lowercase().as_str() {
        "downloads" => "downloads",
        "follows" => "follows",
        "newest" => "newest",
        "updated" => "updated",
        _ => "relevance",
    }
}

pub fn build_search_facets(mc_version: &str, loader: &str, category: Option<&str>) -> String {
    let mut facets: Vec<Vec<String>> = vec![vec!["project_type:mod".into()]];
    if !mc_version.trim().is_empty() {
        facets.push(vec![format!("versions:{}", mc_version.trim())]);
    }
    let loader_lower = loader.trim().to_lowercase();
    if !loader_lower.is_empty() && loader_lower != "vanilla" {
        facets.push(vec![format!("categories:{loader_lower}")]);
    }
    if let Some(cat) = category.filter(|s| !s.trim().is_empty()) {
        facets.push(vec![format!("categories:{}", cat.trim().to_lowercase())]);
    }
    serde_json::to_string(&facets).unwrap_or_else(|_| "[]".into())
}

#[allow(clippy::too_many_arguments)]
pub async fn search_mods(
    client: &reqwest::Client,
    query: &str,
    mc_version: &str,
    loader: &str,
    category: Option<&str>,
    sort: &str,
    limit: u64,
    offset: u64,
) -> LauncherResult<ModrinthSearchResponse> {
    let facets = build_search_facets(mc_version, loader, category);
    let safe_sort = sanitize_sort(sort);
    let data: Value = client
        .get(format!("{MODRINTH_API_BASE}/search"))
        .header("User-Agent", USER_AGENT)
        .query(&[
            ("query", query),
            ("facets", facets.as_str()),
            ("index", safe_sort),
            ("limit", &limit.clamp(1, 50).to_string()),
            ("offset", &offset.to_string()),
        ])
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let hits = data
        .get("hits")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|h| {
                    Some(ModrinthModHit {
                        project_id: h.get("project_id")?.as_str()?.to_string(),
                        slug: h.get("slug")?.as_str()?.to_string(),
                        title: h.get("title")?.as_str()?.to_string(),
                        description: h
                            .get("description")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        author: h
                            .get("author")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Unknown")
                            .to_string(),
                        downloads: h.get("downloads").and_then(|v| v.as_u64()).unwrap_or(0),
                        icon_url: h
                            .get("icon_url")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string()),
                        categories: h
                            .get("categories")
                            .and_then(|c| c.as_array())
                            .map(|cs| {
                                cs.iter()
                                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                                    .collect()
                            })
                            .unwrap_or_default(),
                        versions: h
                            .get("versions")
                            .and_then(|v| v.as_array())
                            .map(|vs| {
                                vs.iter()
                                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                                    .collect()
                            })
                            .unwrap_or_default(),
                        latest_version: h
                            .get("latest_version")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string()),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(ModrinthSearchResponse {
        hits,
        total_hits: data.get("total_hits").and_then(|v| v.as_u64()).unwrap_or(0),
        offset: data.get("offset").and_then(|v| v.as_u64()).unwrap_or(0),
        limit: data.get("limit").and_then(|v| v.as_u64()).unwrap_or(limit),
    })
}

pub async fn install_mod_to_instance(
    client: &reqwest::Client,
    project_id: &str,
    mc_version: &str,
    loader: &str,
    game_dir: &Path,
) -> LauncherResult<InstalledMod> {
    let endpoint = format!(
        "{MODRINTH_API_BASE}/project/{}/version",
        urlencoding::encode(project_id)
    );
    let game_versions_param = if !mc_version.trim().is_empty() {
        Some(serde_json::to_string(&vec![mc_version.trim()])?)
    } else {
        None
    };
    let mut selected_opt: Option<Value> = None;

    for loaders_candidate in loader_query_candidates(loader) {
        let mut req = client.get(&endpoint).header("User-Agent", USER_AGENT);
        if let Some(ref gvp) = game_versions_param {
            req = req.query(&[("game_versions", gvp.as_str())]);
        }

        let loaders_param = if !loaders_candidate.is_empty() {
            Some(serde_json::to_string(&loaders_candidate)?)
        } else {
            None
        };
        if let Some(ref lp) = loaders_param {
            req = req.query(&[("loaders", lp.as_str())]);
        }

        let res = req.send().await?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(LauncherError::NotFound(format!(
                "Modrinth project '{project_id}' was not found"
            )));
        }
        let status = res.status();
        if !status.is_success() {
            return Err(LauncherError::Process(format!(
                "Modrinth API returned HTTP {status} for '{project_id}'"
            )));
        }
        let versions: Vec<Value> = res.json().await?;
        if let Some(first) = versions.into_iter().next() {
            selected_opt = Some(first);
            break;
        }
    }

    let selected = selected_opt.ok_or_else(|| {
        LauncherError::NotFound(format!(
            "No compatible version of '{project_id}' found for Minecraft {mc_version} ({loader})"
        ))
    })?;

    let files = selected
        .get("files")
        .and_then(|f| f.as_array())
        .ok_or_else(|| LauncherError::Process("Modrinth version missing files list".into()))?;
    let primary = files
        .iter()
        .find(|f| f.get("primary").and_then(|p| p.as_bool()).unwrap_or(false))
        .or_else(|| files.first())
        .ok_or_else(|| {
            LauncherError::NotFound("Modrinth version has no downloadable files".into())
        })?;

    let dl_url = primary
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| LauncherError::Process("Modrinth file missing URL".into()))?;
    let file_name = primary
        .get("filename")
        .and_then(|v| v.as_str())
        .ok_or_else(|| LauncherError::Process("Modrinth file missing filename".into()))?;
    validate_safe_filename(file_name)?;
    let sha1 = primary
        .get("hashes")
        .and_then(|h| h.get("sha1"))
        .and_then(|v| v.as_str());

    let mods_dir = game_dir.join("mods");
    tokio::fs::create_dir_all(&mods_dir).await?;
    let dest = mods_dir.join(file_name);
    let size_bytes = download_file_verified(client, dl_url, &dest, sha1).await?;

    Ok(InstalledMod {
        display_name: file_name.trim_end_matches(".jar").to_string(),
        file_name: file_name.to_string(),
        enabled: true,
        size_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_modrinth_facets_json() {
        let json = build_search_facets("1.21.4", "Fabric", Some("optimization"));
        let parsed: Vec<Vec<String>> = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.len(), 4);
        assert!(parsed.contains(&vec!["project_type:mod".to_string()]));
        assert!(parsed.contains(&vec!["versions:1.21.4".to_string()]));
        assert!(parsed.contains(&vec!["categories:fabric".to_string()]));
        assert!(parsed.contains(&vec!["categories:optimization".to_string()]));

        let vanilla = build_search_facets("1.8.9", "Vanilla", None);
        let parsed_v: Vec<Vec<String>> = serde_json::from_str(&vanilla).unwrap();
        assert_eq!(parsed_v.len(), 2);

        let all = build_search_facets("", "", None);
        let parsed_all: Vec<Vec<String>> = serde_json::from_str(&all).unwrap();
        assert_eq!(parsed_all, vec![vec!["project_type:mod".to_string()]]);
    }

    #[test]
    fn sanitizes_modrinth_sort_values() {
        assert_eq!(sanitize_sort("downloads"), "downloads");
        assert_eq!(sanitize_sort("UPDATED"), "updated");
        assert_eq!(sanitize_sort("bogus"), "relevance");
    }

    #[test]
    fn ornithe_queries_fallback_to_fabric() {
        assert_eq!(
            loader_query_candidates("ornithe"),
            vec![
                vec!["ornithe".to_string()],
                vec!["ornithe".to_string(), "fabric".to_string()],
            ]
        );
        assert_eq!(
            loader_query_candidates("Fabric"),
            vec![vec!["fabric".to_string()]]
        );
        assert_eq!(
            loader_query_candidates("Vanilla"),
            vec![Vec::<String>::new()]
        );
    }
}
