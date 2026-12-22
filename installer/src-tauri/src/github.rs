use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, USER_AGENT};
use reqwest::StatusCode;
use serde::Deserialize;
use std::time::Duration;

use crate::error::InstallerError;
use crate::models::ReleaseInfo;

const REPO_OWNER: &str = "NaiiJea";
const REPO_NAME: &str = "Loser-Launcher";

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    draft: bool,
    #[allow(dead_code)]
    prerelease: bool,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

pub fn build_http_client() -> Result<reqwest::Client, InstallerError> {
    let mut headers = HeaderMap::new();
    let ua = format!("LoserLauncherSetup/{}", env!("CARGO_PKG_VERSION"));
    headers.insert(
        USER_AGENT,
        HeaderValue::from_str(&ua).map_err(|e| InstallerError::Network(e.to_string()))?,
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );

    reqwest::Client::builder()
        .default_headers(headers)
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| InstallerError::Network(e.to_string()))
}

pub async fn fetch_latest_release_info() -> Result<ReleaseInfo, InstallerError> {
    let client = build_http_client()?;
    let latest_url = format!(
        "https://api.github.com/repos/{}/{}/releases/latest",
        REPO_OWNER, REPO_NAME
    );

    let response = client
        .get(&latest_url)
        .send()
        .await
        .map_err(|e| InstallerError::Network(e.to_string()))?;

    if response.status().is_success() {
        let release: GitHubRelease = response
            .json()
            .await
            .map_err(|e| InstallerError::Network(format!("Failed to parse release JSON: {e}")))?;
        return select_release_info(release);
    }

    if response.status() == StatusCode::NOT_FOUND {
        // Fallback for repositories that currently only publish prereleases.
        let list_url = format!(
            "https://api.github.com/repos/{}/{}/releases?per_page=10",
            REPO_OWNER, REPO_NAME
        );
        let list_response = client
            .get(&list_url)
            .send()
            .await
            .map_err(|e| InstallerError::Network(e.to_string()))?;

        if !list_response.status().is_success() {
            let status = list_response.status().as_u16();
            let body = list_response.text().await.unwrap_or_default();
            return Err(InstallerError::GitHubApi {
                status,
                message: truncate_body(&body),
            });
        }

        let releases: Vec<GitHubRelease> = list_response.json().await.map_err(|e| {
            InstallerError::Network(format!("Failed to parse releases list JSON: {e}"))
        })?;

        for release in releases.into_iter().filter(|r| !r.draft) {
            if let Ok(info) = select_release_info(release) {
                return Ok(info);
            }
        }

        return Err(InstallerError::NoCompatibleAsset(format!(
            "{REPO_OWNER}/{REPO_NAME} (no non-draft release with a Windows .exe or .zip asset)"
        )));
    }

    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    Err(InstallerError::GitHubApi {
        status,
        message: truncate_body(&body),
    })
}

fn select_release_info(release: GitHubRelease) -> Result<ReleaseInfo, InstallerError> {
    let chosen = pick_windows_asset(&release.assets)
        .ok_or_else(|| InstallerError::NoCompatibleAsset(release.tag_name.clone()))?;

    let sha256_url = find_sha256_asset(&release.assets, &chosen.name)
        .map(|asset| asset.browser_download_url.clone());

    let display_name = release
        .name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| release.tag_name.clone());

    Ok(ReleaseInfo {
        tag: release.tag_name,
        name: display_name,
        asset_url: chosen.browser_download_url.clone(),
        asset_name: chosen.name.clone(),
        asset_size: chosen.size,
        sha256_url,
    })
}

fn pick_windows_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let mut best: Option<(i32, &GitHubAsset)> = None;

    for asset in assets {
        let lower = asset.name.to_ascii_lowercase();

        // Skip bootstrapper, checksums, signatures, and non-Windows packages.
        if lower == "loserlaunchersetup.exe"
            || lower.contains("bootstrapper")
            || lower.ends_with(".sha256")
            || lower.ends_with(".sha256sum")
            || lower.ends_with(".sig")
            || lower.ends_with(".asc")
            || lower.ends_with(".txt")
            || lower.ends_with(".json")
            || lower.ends_with(".yml")
            || lower.ends_with(".yaml")
            || lower.ends_with(".dmg")
            || lower.ends_with(".appimage")
            || lower.ends_with(".deb")
            || lower.ends_with(".rpm")
            || lower.ends_with(".tar.gz")
            || lower.ends_with(".msi")
        {
            continue;
        }

        let score = if lower.ends_with(".exe") {
            let mut s = 100;
            if lower.contains("setup") || lower.contains("nsis") || lower.contains("installer") {
                s += 25;
            }
            if lower.contains("x64") || lower.contains("x86_64") || lower.contains("amd64") {
                s += 10;
            }
            if lower.contains("arm64") {
                s -= 20;
            }
            s
        } else if lower.ends_with(".zip") {
            // Ignore macOS / Linux zip bundles if clearly labeled.
            if lower.contains("macos")
                || lower.contains("darwin")
                || lower.contains("linux")
                || lower.contains("app.tar")
            {
                continue;
            }
            let mut s = 80;
            if lower.contains("win") || lower.contains("windows") || lower.contains("portable") {
                s += 15;
            }
            if lower.contains("x64") || lower.contains("x86_64") || lower.contains("amd64") {
                s += 10;
            }
            if lower.contains("arm64") {
                s -= 20;
            }
            s
        } else {
            continue;
        };

        if best.is_none_or(|(best_score, _)| score > best_score) {
            best = Some((score, asset));
        }
    }

    best.map(|(_, asset)| asset)
}

fn find_sha256_asset<'a>(assets: &'a [GitHubAsset], asset_name: &str) -> Option<&'a GitHubAsset> {
    let target_lower = asset_name.to_ascii_lowercase();
    let exact_sha256 = format!("{target_lower}.sha256");
    let exact_sha256_txt = format!("{target_lower}.sha256.txt");

    // 1. Exact match for `<asset_name>.sha256` or `<asset_name>.sha256.txt`.
    if let Some(asset) = assets.iter().find(|a| {
        let lower = a.name.to_ascii_lowercase();
        lower == exact_sha256 || lower == exact_sha256_txt
    }) {
        return Some(asset);
    }

    // 2. Fallback to a shared checksums file on the release.
    assets.iter().find(|a| {
        let lower = a.name.to_ascii_lowercase();
        lower == "sha256sums"
            || lower == "sha256sums.txt"
            || lower == "checksums.sha256"
            || lower == "checksums.txt"
    })
}

fn truncate_body(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.chars().count() <= 240 {
        trimmed.to_string()
    } else {
        format!("{}...", trimmed.chars().take(240).collect::<String>())
    }
}
