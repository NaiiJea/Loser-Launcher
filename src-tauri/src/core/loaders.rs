use std::collections::HashSet;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{LauncherError, LauncherResult};

const USER_AGENT: &str = concat!("LoserLauncher/", env!("CARGO_PKG_VERSION"));
const MAVEN_CENTRAL_BASE: &str = "https://repo1.maven.org/maven2";
const ORNITHE_LOG4J_COORDS: [&str; 2] = [
    "org.apache.logging.log4j:log4j-api:2.17.1",
    "org.apache.logging.log4j:log4j-core:2.17.1",
];
const ORNITHE_GSON_COORD: &str = "com.google.code.gson:gson:2.10.1";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum ModLoaderKind {
    Vanilla,
    Fabric,
    Ornithe,
}

impl ModLoaderKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Vanilla => "Vanilla",
            Self::Fabric => "Fabric",
            Self::Ornithe => "Ornithe",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionInfo {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone)]
pub struct LoaderLibrary {
    pub name: String,
    pub path: String,
    pub url: String,
    pub sha1: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct LoaderProfilePatch {
    pub main_class: Option<String>,
    pub libraries: Vec<LoaderLibrary>,
    pub extra_jvm_args: Vec<String>,
    pub extra_game_args: Vec<String>,
}

/// Mod loader trait supporting Vanilla, Fabric, and Ornithe.
#[async_trait]
pub trait ModLoader: Send + Sync {
    fn kind(&self) -> ModLoaderKind;

    async fn list_loader_versions(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
    ) -> LauncherResult<Vec<LoaderVersionInfo>>;

    async fn resolve_profile(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
        loader_version: Option<&str>,
    ) -> LauncherResult<LoaderProfilePatch>;
}

/// Return a version-independent Maven key (`group:artifact` or `group:artifact:classifier`)
/// used to deduplicate loader-overridden libraries against Mojang's base manifest.
pub fn maven_artifact_key(coord: &str) -> Option<String> {
    let coords_part = coord.split_once('@').map(|(c, _)| c).unwrap_or(coord);
    let parts: Vec<&str> = coords_part.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group = parts[0].trim();
    let artifact = parts[1].trim();
    if group.is_empty() || artifact.is_empty() {
        return None;
    }
    if parts.len() >= 4 && !parts[3].trim().is_empty() {
        Some(format!("{group}:{artifact}:{}", parts[3].trim()))
    } else {
        Some(format!("{group}:{artifact}"))
    }
}

/// Convert Maven coordinates `group:artifact:version[:classifier][@ext]` to a relative repository path.
pub fn maven_coord_to_path(coord: &str) -> LauncherResult<String> {
    let (coords_part, ext) = match coord.split_once('@') {
        Some((c, e)) => (c, e),
        None => (coord, "jar"),
    };
    let parts: Vec<&str> = coords_part.split(':').collect();
    if parts.len() < 3 {
        return Err(LauncherError::InvalidInput(format!(
            "Invalid Maven coordinate: {coord}"
        )));
    }
    let group_path = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let file_name = if parts.len() >= 4 && !parts[3].is_empty() {
        format!("{artifact}-{version}-{}.{ext}", parts[3])
    } else {
        format!("{artifact}-{version}.{ext}")
    };
    Ok(format!("{group_path}/{artifact}/{version}/{file_name}"))
}

fn parse_fabric_style_versions(data: Vec<Value>) -> Vec<LoaderVersionInfo> {
    data.into_iter()
        .filter_map(|item| {
            let loader = item.get("loader")?;
            let version = loader.get("version")?.as_str()?.to_string();
            let stable = loader
                .get("stable")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            Some(LoaderVersionInfo { version, stable })
        })
        .collect()
}

fn parse_fabric_style_profile(
    profile: &Value,
    default_maven: &str,
) -> LauncherResult<LoaderProfilePatch> {
    let main_class = profile
        .get("mainClass")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut libraries = Vec::new();
    if let Some(arr) = profile.get("libraries").and_then(|v| v.as_array()) {
        for lib in arr {
            let Some(name) = lib.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let base_url = lib
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or(default_maven)
                .trim_end_matches('/');
            let rel_path = maven_coord_to_path(name)?;
            let full_url = format!("{base_url}/{rel_path}");
            let sha1 = lib
                .get("sha1")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            libraries.push(LoaderLibrary {
                name: name.to_string(),
                path: rel_path,
                url: full_url,
                sha1,
            });
        }
    }

    let extra_jvm_args = extract_string_args(profile.get("arguments").and_then(|a| a.get("jvm")));
    let extra_game_args = extract_string_args(profile.get("arguments").and_then(|a| a.get("game")));

    Ok(LoaderProfilePatch {
        main_class,
        libraries,
        extra_jvm_args,
        extra_game_args,
    })
}

async fn resolve_loader_version_pick<L: ModLoader + ?Sized>(
    loader: &L,
    client: &reqwest::Client,
    mc_version: &str,
    requested: Option<&str>,
) -> LauncherResult<String> {
    if let Some(v) = requested.filter(|s| !s.trim().is_empty()) {
        return Ok(v.to_string());
    }
    let available = loader.list_loader_versions(client, mc_version).await?;
    available
        .iter()
        .find(|v| v.stable)
        .or_else(|| available.first())
        .map(|v| v.version.clone())
        .ok_or_else(|| {
            LauncherError::NotFound(format!(
                "No {} loader builds available for Minecraft {mc_version}",
                loader.kind().as_str()
            ))
        })
}

pub struct VanillaLoader;

#[async_trait]
impl ModLoader for VanillaLoader {
    fn kind(&self) -> ModLoaderKind {
        ModLoaderKind::Vanilla
    }

    async fn list_loader_versions(
        &self,
        _client: &reqwest::Client,
        _mc_version: &str,
    ) -> LauncherResult<Vec<LoaderVersionInfo>> {
        Ok(vec![])
    }

    async fn resolve_profile(
        &self,
        _client: &reqwest::Client,
        _mc_version: &str,
        _loader_version: Option<&str>,
    ) -> LauncherResult<LoaderProfilePatch> {
        Ok(LoaderProfilePatch::default())
    }
}

pub struct FabricLoader;

#[async_trait]
impl ModLoader for FabricLoader {
    fn kind(&self) -> ModLoaderKind {
        ModLoaderKind::Fabric
    }

    async fn list_loader_versions(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
    ) -> LauncherResult<Vec<LoaderVersionInfo>> {
        let url = format!(
            "https://meta.fabricmc.net/v2/versions/loader/{}",
            urlencoding::encode(mc_version)
        );
        let data: Vec<Value> = client
            .get(&url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;

        Ok(parse_fabric_style_versions(data))
    }

    async fn resolve_profile(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
        loader_version: Option<&str>,
    ) -> LauncherResult<LoaderProfilePatch> {
        let resolved_version =
            resolve_loader_version_pick(self, client, mc_version, loader_version).await?;
        let profile_url = format!(
            "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
            urlencoding::encode(mc_version),
            urlencoding::encode(&resolved_version)
        );
        let profile: Value = client
            .get(&profile_url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;

        parse_fabric_style_profile(&profile, "https://maven.fabricmc.net/")
    }
}

/// Ensure Ornithe profiles include Log4j 2.17.1 (`log4j-api` & `log4j-core`) so
/// `maven_artifact_key` deduplication cleanly overrides vanilla 1.8.9's `2.0-beta9`.
pub fn ensure_ornithe_log4j_overrides(patch: &mut LoaderProfilePatch) {
    let mut existing: HashSet<String> = patch
        .libraries
        .iter()
        .filter_map(|lib| maven_artifact_key(&lib.name))
        .collect();

    for coord in ORNITHE_LOG4J_COORDS {
        let Some(key) = maven_artifact_key(coord) else {
            continue;
        };
        if !existing.insert(key) {
            continue;
        }
        if let Ok(rel_path) = maven_coord_to_path(coord) {
            patch.libraries.push(LoaderLibrary {
                name: coord.to_string(),
                url: format!("{MAVEN_CENTRAL_BASE}/{rel_path}"),
                path: rel_path,
                sha1: None,
            });
        }
    }
}

/// Ensure Ornithe profiles include Gson 2.10.1 so `maven_artifact_key` deduplication
/// cleanly overrides vanilla 1.8.9's `com.google.code.gson:gson:2.2.4`, avoiding
/// `NoSuchMethodError` on `JsonParser.parseReader` / `JsonParser.parseString`.
pub fn ensure_ornithe_gson_override(patch: &mut LoaderProfilePatch) {
    let existing: HashSet<String> = patch
        .libraries
        .iter()
        .filter_map(|lib| maven_artifact_key(&lib.name))
        .collect();

    let Some(key) = maven_artifact_key(ORNITHE_GSON_COORD) else {
        return;
    };
    if existing.contains(&key) {
        return;
    }
    if let Ok(rel_path) = maven_coord_to_path(ORNITHE_GSON_COORD) {
        patch.libraries.push(LoaderLibrary {
            name: ORNITHE_GSON_COORD.to_string(),
            url: format!("{MAVEN_CENTRAL_BASE}/{rel_path}"),
            path: rel_path,
            sha1: None,
        });
    }
}

/// Generate Ornithe Meta API game version candidates.
/// Legacy versions such as `1.8.9` are split into client/server variants (`1.8.9-client`).
pub fn ornithe_game_version_candidates(mc_version: &str) -> Vec<String> {
    let trimmed = mc_version.trim();
    if trimmed.ends_with("-client") || trimmed.ends_with("-server") {
        return vec![trimmed.to_string()];
    }
    vec![trimmed.to_string(), format!("{trimmed}-client")]
}

/// Ornithe MC Meta API implementation with `-client` suffix and v3 endpoint fallback.
pub struct OrnitheLoader;

#[async_trait]
impl ModLoader for OrnitheLoader {
    fn kind(&self) -> ModLoaderKind {
        ModLoaderKind::Ornithe
    }

    async fn list_loader_versions(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
    ) -> LauncherResult<Vec<LoaderVersionInfo>> {
        let mut last_err: Option<LauncherError> = None;
        for candidate in ornithe_game_version_candidates(mc_version) {
            let encoded = urlencoding::encode(&candidate);
            let urls = [
                format!("https://meta.ornithemc.net/v3/versions/fabric-loader/{encoded}"),
                format!("https://meta.ornithemc.net/v3/versions/gen2/fabric-loader/{encoded}"),
                format!("https://meta.ornithemc.net/v3/versions/loader/{encoded}"),
            ];
            for url in urls {
                let res = match client
                    .get(&url)
                    .header("User-Agent", USER_AGENT)
                    .send()
                    .await
                {
                    Ok(r) => r,
                    Err(e) => {
                        last_err = Some(LauncherError::Http(e));
                        continue;
                    }
                };
                let status = res.status();
                if status == reqwest::StatusCode::NOT_FOUND
                    || status == reqwest::StatusCode::BAD_REQUEST
                {
                    continue;
                }
                if !status.is_success() {
                    last_err = Some(LauncherError::Process(format!(
                        "Ornithe meta API returned HTTP {status} for {url}"
                    )));
                    continue;
                }
                let data: Vec<Value> = res.json().await?;
                let parsed = parse_fabric_style_versions(data);
                if !parsed.is_empty() {
                    return Ok(parsed);
                }
            }
        }
        if let Some(err) = last_err {
            return Err(err);
        }
        Ok(vec![])
    }

    async fn resolve_profile(
        &self,
        client: &reqwest::Client,
        mc_version: &str,
        loader_version: Option<&str>,
    ) -> LauncherResult<LoaderProfilePatch> {
        let resolved_version =
            resolve_loader_version_pick(self, client, mc_version, loader_version).await?;
        let encoded_loader = urlencoding::encode(&resolved_version);
        let mut last_detail = format!("no matching endpoint for {mc_version} / {resolved_version}");
        for candidate in ornithe_game_version_candidates(mc_version) {
            let encoded = urlencoding::encode(&candidate);
            let urls = [
                format!(
                    "https://meta.ornithemc.net/v3/versions/fabric-loader/{encoded}/{encoded_loader}/profile/json"
                ),
                format!(
                    "https://meta.ornithemc.net/v3/versions/gen2/fabric-loader/{encoded}/{encoded_loader}/profile/json"
                ),
                format!(
                    "https://meta.ornithemc.net/v3/versions/loader/{encoded}/{encoded_loader}/profile/json"
                ),
            ];
            for url in urls {
                let res = match client
                    .get(&url)
                    .header("User-Agent", USER_AGENT)
                    .send()
                    .await
                {
                    Ok(r) => r,
                    Err(e) => {
                        last_detail = format!("{url}: {e}");
                        continue;
                    }
                };
                let status = res.status();
                if status == reqwest::StatusCode::NOT_FOUND
                    || status == reqwest::StatusCode::BAD_REQUEST
                {
                    last_detail = format!("{url} returned HTTP {status}");
                    continue;
                }
                if !status.is_success() {
                    last_detail = format!("{url} returned HTTP {status}");
                    continue;
                }
                let profile: Value = res.json().await?;
                let mut patch =
                    parse_fabric_style_profile(&profile, "https://maven.ornithemc.net/releases/")?;
                ensure_ornithe_log4j_overrides(&mut patch);
                ensure_ornithe_gson_override(&mut patch);
                return Ok(patch);
            }
        }
        Err(LauncherError::NotFound(format!(
            "Failed to resolve Ornithe profile JSON for Minecraft {mc_version} (loader {resolved_version}): {last_detail}"
        )))
    }
}

fn extract_string_args(node: Option<&Value>) -> Vec<String> {
    let Some(arr) = node.and_then(|v| v.as_array()) else {
        return vec![];
    };
    arr.iter()
        .filter_map(|v| v.as_str().map(|s| s.to_string()))
        .collect()
}

pub fn get_loader(kind: ModLoaderKind) -> Box<dyn ModLoader> {
    match kind {
        ModLoaderKind::Vanilla => Box::new(VanillaLoader),
        ModLoaderKind::Fabric => Box::new(FabricLoader),
        ModLoaderKind::Ornithe => Box::new(OrnitheLoader),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_maven_coords() {
        assert_eq!(
            maven_coord_to_path("net.fabricmc:fabric-loader:0.16.10").unwrap(),
            "net/fabricmc/fabric-loader/0.16.10/fabric-loader-0.16.10.jar"
        );
        assert_eq!(
            maven_coord_to_path("org.lwjgl:lwjgl:3.3.3:natives-linux").unwrap(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-linux.jar"
        );
    }

    #[test]
    fn extracts_maven_artifact_keys() {
        assert_eq!(
            maven_artifact_key("org.ow2.asm:asm:9.7.1"),
            Some("org.ow2.asm:asm".into())
        );
        assert_eq!(
            maven_artifact_key("org.lwjgl:lwjgl:3.3.3:natives-linux@jar"),
            Some("org.lwjgl:lwjgl:natives-linux".into())
        );
        assert_eq!(maven_artifact_key("invalid"), None);
    }

    #[test]
    fn returns_supported_loaders() {
        assert_eq!(
            get_loader(ModLoaderKind::Vanilla).kind(),
            ModLoaderKind::Vanilla
        );
        assert_eq!(
            get_loader(ModLoaderKind::Fabric).kind(),
            ModLoaderKind::Fabric
        );
        assert_eq!(
            get_loader(ModLoaderKind::Ornithe).kind(),
            ModLoaderKind::Ornithe
        );
    }

    #[test]
    fn ornithe_candidates_include_client_suffix() {
        assert_eq!(
            ornithe_game_version_candidates("1.8.9"),
            vec!["1.8.9".to_string(), "1.8.9-client".to_string()]
        );
        assert_eq!(
            ornithe_game_version_candidates("1.8.9-client"),
            vec!["1.8.9-client".to_string()]
        );
    }

    #[test]
    fn ornithe_profile_adds_log4j_2_17_1_without_duplicating() {
        let mut patch = LoaderProfilePatch::default();
        ensure_ornithe_log4j_overrides(&mut patch);
        assert_eq!(patch.libraries.len(), 2);
        assert_eq!(
            patch.libraries[0].name,
            "org.apache.logging.log4j:log4j-api:2.17.1"
        );
        assert_eq!(
            patch.libraries[0].url,
            "https://repo1.maven.org/maven2/org/apache/logging/log4j/log4j-api/2.17.1/log4j-api-2.17.1.jar"
        );
        assert_eq!(
            patch.libraries[1].name,
            "org.apache.logging.log4j:log4j-core:2.17.1"
        );
        assert_eq!(
            patch.libraries[1].url,
            "https://repo1.maven.org/maven2/org/apache/logging/log4j/log4j-core/2.17.1/log4j-core-2.17.1.jar"
        );

        // Calling again must not duplicate either artifact.
        ensure_ornithe_log4j_overrides(&mut patch);
        assert_eq!(patch.libraries.len(), 2);
    }

    #[test]
    fn ornithe_profile_adds_gson_2_10_1_without_duplicating() {
        let mut patch = LoaderProfilePatch::default();
        ensure_ornithe_gson_override(&mut patch);
        assert_eq!(patch.libraries.len(), 1);
        assert_eq!(patch.libraries[0].name, "com.google.code.gson:gson:2.10.1");
        assert_eq!(
            patch.libraries[0].path,
            "com/google/code/gson/gson/2.10.1/gson-2.10.1.jar"
        );
        assert_eq!(
            patch.libraries[0].url,
            "https://repo1.maven.org/maven2/com/google/code/gson/gson/2.10.1/gson-2.10.1.jar"
        );

        // Calling again must not duplicate the artifact.
        ensure_ornithe_gson_override(&mut patch);
        assert_eq!(patch.libraries.len(), 1);
    }
}
