use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha1::{Digest, Sha1};

use crate::core::events::{DownloadProgressEvent, ProgressSink};
use crate::core::instances::Instance;
use crate::core::loaders::{get_loader, maven_coord_to_path};
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

pub const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftVersionInfo {
    pub id: String,
    pub version_type: String,
    pub url: String,
    pub release_time: String,
}

#[derive(Debug, Clone)]
pub struct DownloadTask {
    pub url: String,
    pub dest: PathBuf,
    pub sha1: Option<String>,
    pub label: String,
}

#[derive(Debug, Clone)]
pub struct ResolvedLaunchBundle {
    pub main_class: String,
    pub version_id: String,
    pub asset_index_id: String,
    pub assets_dir: PathBuf,
    pub natives_dir: PathBuf,
    pub classpath: Vec<PathBuf>,
    pub java_major_version: u32,
    pub legacy_minecraft_args: Option<String>,
    pub modern_game_args: Vec<String>,
    pub modern_jvm_args: Vec<String>,
}

pub fn current_os_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

pub fn current_arch_bits() -> &'static str {
    if cfg!(target_pointer_width = "64") {
        "64"
    } else {
        "32"
    }
}

/// Evaluate Mojang library/argument OS rules array.
pub fn rules_allow_os(rules: Option<&Value>, os_name: &str, arch: &str) -> bool {
    let Some(arr) = rules.and_then(|v| v.as_array()) else {
        return true;
    };
    if arr.is_empty() {
        return true;
    }

    let mut allowed = false;
    for rule in arr {
        let action = rule.get("action").and_then(|v| v.as_str()).unwrap_or("allow");
        if rule.get("features").is_some() {
            // Skip feature-gated args (demo, custom resolution handled separately)
            continue;
        }
        let os_matches = match rule.get("os") {
            None => true,
            Some(os_obj) => {
                let name_ok = os_obj
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n == os_name)
                    .unwrap_or(true);
                let arch_ok = os_obj
                    .get("arch")
                    .and_then(|v| v.as_str())
                    .map(|a| (a == "x86" && arch == "32") || (a == "x86_64" && arch == "64") || a == arch)
                    .unwrap_or(true);
                name_ok && arch_ok
            }
        };

        if os_matches {
            allowed = action == "allow";
        }
    }
    allowed
}

pub fn verify_sha1_bytes(bytes: &[u8], expected: &str) -> bool {
    let mut hasher = Sha1::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected.trim())
}

pub fn verify_sha1_file(path: &Path, expected: &str) -> bool {
    let Ok(bytes) = std::fs::read(path) else {
        return false;
    };
    verify_sha1_bytes(&bytes, expected)
}

pub async fn fetch_minecraft_versions(client: &reqwest::Client) -> LauncherResult<Vec<MinecraftVersionInfo>> {
    let data: Value = client
        .get(MOJANG_MANIFEST_URL)
        .header("User-Agent", "LoserLauncher/0.1.0")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let versions = data
        .get("versions")
        .and_then(|v| v.as_array())
        .ok_or_else(|| LauncherError::Process("Invalid Mojang version manifest".into()))?
        .iter()
        .filter_map(|v| {
            Some(MinecraftVersionInfo {
                id: v.get("id")?.as_str()?.to_string(),
                version_type: v.get("type")?.as_str()?.to_string(),
                url: v.get("url")?.as_str()?.to_string(),
                release_time: v.get("releaseTime")?.as_str()?.to_string(),
            })
        })
        .collect();
    Ok(versions)
}

pub async fn download_file_verified(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
) -> LauncherResult<u64> {
    if dest.exists() {
        if let Some(sha1) = expected_sha1 {
            if verify_sha1_file(dest, sha1) {
                return Ok(std::fs::metadata(dest)?.len());
            }
        } else {
            return Ok(std::fs::metadata(dest)?.len());
        }
    }

    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let mut last_err = None;
    for attempt in 0..3 {
        let result = async {
            let bytes = client
                .get(url)
                .header("User-Agent", "LoserLauncher/0.1.0")
                .send()
                .await?
                .error_for_status()?
                .bytes()
                .await?;

            if let Some(expected) = expected_sha1 {
                if !verify_sha1_bytes(&bytes, expected) {
                    let mut hasher = Sha1::new();
                    hasher.update(&bytes);
                    let actual = hex::encode(hasher.finalize());
                    return Err(LauncherError::ChecksumMismatch {
                        file: dest.to_string_lossy().to_string(),
                        expected: expected.to_string(),
                        actual,
                    });
                }
            }

            let tmp = dest.with_extension("tmp");
            std::fs::write(&tmp, &bytes)?;
            std::fs::rename(&tmp, dest)?;
            Ok::<u64, LauncherError>(bytes.len() as u64)
        }
        .await;

        match result {
            Ok(len) => return Ok(len),
            Err(err) => {
                last_err = Some(err);
                if attempt < 2 {
                    tokio::time::sleep(std::time::Duration::from_millis(350 * (attempt + 1) as u64)).await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| LauncherError::Process(format!("Failed to download {url}"))))
}

async fn run_concurrent_downloads(
    client: &reqwest::Client,
    tasks: Vec<DownloadTask>,
    concurrency: usize,
    instance_id: &str,
    stage: &str,
    progress: &ProgressSink,
) -> LauncherResult<u64> {
    let total = tasks.len();
    if total == 0 {
        return Ok(0);
    }
    let completed = Arc::new(AtomicUsize::new(0));
    let total_bytes = Arc::new(AtomicU64::new(0));
    let client_ref = client.clone();
    let inst_id = instance_id.to_string();
    let stage_name = stage.to_string();
    let sink = progress.clone();

    let results: Vec<LauncherResult<()>> = stream::iter(tasks.into_iter().map(|task| {
        let client_inner = client_ref.clone();
        let completed_inner = completed.clone();
        let bytes_inner = total_bytes.clone();
        let inst_inner = inst_id.clone();
        let stage_inner = stage_name.clone();
        let sink_inner = sink.clone();
        async move {
            let n = download_file_verified(
                &client_inner,
                &task.url,
                &task.dest,
                task.sha1.as_deref(),
            )
            .await?;
            let done_count = completed_inner.fetch_add(1, Ordering::Relaxed) + 1;
            let bytes_sum = bytes_inner.fetch_add(n, Ordering::Relaxed) + n;
            sink_inner(DownloadProgressEvent {
                instance_id: inst_inner,
                stage: stage_inner,
                current: done_count,
                total,
                current_file: task.label,
                bytes_downloaded: bytes_sum,
                done: false,
            });
            Ok(())
        }
    }))
    .buffer_unordered(concurrency.clamp(1, 32))
    .collect()
    .await;

    for r in results {
        r?;
    }
    Ok(total_bytes.load(Ordering::Relaxed))
}

fn extract_native_jar(jar_path: &Path, natives_dir: &Path) -> LauncherResult<()> {
    let file = std::fs::File::open(jar_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        if entry.is_dir() || name.starts_with("META-INF/") {
            continue;
        }
        let Some(safe_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = natives_dir.join(safe_path);
        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf)?;
        std::fs::write(&out_path, buf)?;
    }
    Ok(())
}

fn extract_argument_list(node: Option<&Value>, os_name: &str, arch: &str) -> Vec<String> {
    let Some(arr) = node.and_then(|v| v.as_array()) else {
        return vec![];
    };
    let mut out = Vec::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            out.push(s.to_string());
        } else if let Some(obj) = item.as_object() {
            if !rules_allow_os(obj.get("rules"), os_name, arch) {
                continue;
            }
            if let Some(val) = obj.get("value") {
                if let Some(s) = val.as_str() {
                    out.push(s.to_string());
                } else if let Some(v_arr) = val.as_array() {
                    for v in v_arr {
                        if let Some(s) = v.as_str() {
                            out.push(s.to_string());
                        }
                    }
                }
            }
        }
    }
    out
}

pub async fn prepare_instance_files(
    client: &reqwest::Client,
    paths: &AppPaths,
    instance: &Instance,
    concurrency: usize,
    progress: ProgressSink,
) -> LauncherResult<ResolvedLaunchBundle> {
    let os_name = current_os_name();
    let arch = current_arch_bits();

    progress(DownloadProgressEvent {
        instance_id: instance.id.clone(),
        stage: "Fetching version manifest".into(),
        current: 0,
        total: 1,
        current_file: instance.mc_version.clone(),
        bytes_downloaded: 0,
        done: false,
    });

    // 1. Fetch & cache Mojang version JSON
    let versions = fetch_minecraft_versions(client).await?;
    let meta = versions
        .iter()
        .find(|v| v.id == instance.mc_version)
        .ok_or_else(|| {
            LauncherError::NotFound(format!(
                "Minecraft version '{}' not found in Mojang manifest",
                instance.mc_version
            ))
        })?;

    let version_dir = paths.versions_dir().join(&instance.mc_version);
    std::fs::create_dir_all(&version_dir)?;
    let version_json_path = version_dir.join(format!("{}.json", instance.mc_version));
    let version_json_text = if version_json_path.exists() {
        std::fs::read_to_string(&version_json_path)?
    } else {
        let text = client
            .get(&meta.url)
            .header("User-Agent", "LoserLauncher/0.1.0")
            .send()
            .await?
            .error_for_status()?
            .text()
            .await?;
        std::fs::write(&version_json_path, &text)?;
        text
    };
    let version_json: Value = serde_json::from_str(&version_json_text)?;

    // Required Java major version (legacy versions omit javaVersion -> Java 8)
    let java_major_version = version_json
        .get("javaVersion")
        .and_then(|j| j.get("majorVersion"))
        .and_then(|v| v.as_u64())
        .unwrap_or(8) as u32;

    // 2. Client JAR
    let client_dl = version_json
        .get("downloads")
        .and_then(|d| d.get("client"))
        .ok_or_else(|| LauncherError::Process("Missing client JAR metadata".into()))?;
    let client_url = client_dl
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| LauncherError::Process("Missing client JAR URL".into()))?;
    let client_sha1 = client_dl.get("sha1").and_then(|v| v.as_str());
    let client_jar_path = version_dir.join(format!("{}.jar", instance.mc_version));

    progress(DownloadProgressEvent {
        instance_id: instance.id.clone(),
        stage: "Downloading client JAR".into(),
        current: 0,
        total: 1,
        current_file: format!("{}.jar", instance.mc_version),
        bytes_downloaded: 0,
        done: false,
    });
    download_file_verified(client, client_url, &client_jar_path, client_sha1).await?;

    // 3. Libraries & OS natives
    let natives_dir = PathBuf::from(&instance.game_dir)
        .join("natives")
        .join(&instance.mc_version);
    std::fs::create_dir_all(&natives_dir)?;

    let mut lib_tasks: Vec<DownloadTask> = Vec::new();
    let mut native_jars: Vec<PathBuf> = Vec::new();
    let mut classpath_set: HashSet<PathBuf> = HashSet::new();
    let mut classpath: Vec<PathBuf> = Vec::new();

    if let Some(libs) = version_json.get("libraries").and_then(|l| l.as_array()) {
        for lib in libs {
            if !rules_allow_os(lib.get("rules"), os_name, arch) {
                continue;
            }
            // Main artifact
            if let Some(artifact) = lib.get("downloads").and_then(|d| d.get("artifact")) {
                if let (Some(url), Some(rel)) = (
                    artifact.get("url").and_then(|v| v.as_str()),
                    artifact.get("path").and_then(|v| v.as_str()),
                ) {
                    let dest = paths.libraries_dir().join(rel);
                    let sha1 = artifact.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string());
                    lib_tasks.push(DownloadTask {
                        url: url.to_string(),
                        dest: dest.clone(),
                        sha1,
                        label: rel.to_string(),
                    });
                    if classpath_set.insert(dest.clone()) {
                        classpath.push(dest);
                    }
                }
            } else if let Some(name) = lib.get("name").and_then(|v| v.as_str()) {
                if let Ok(rel) = maven_coord_to_path(name) {
                    let url = format!(
                        "{}/{}",
                        lib.get("url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("https://libraries.minecraft.net")
                            .trim_end_matches('/'),
                        rel
                    );
                    let dest = paths.libraries_dir().join(&rel);
                    lib_tasks.push(DownloadTask {
                        url,
                        dest: dest.clone(),
                        sha1: None,
                        label: rel,
                    });
                    if classpath_set.insert(dest.clone()) {
                        classpath.push(dest);
                    }
                }
            }

            // Legacy classifiers natives (1.8.9 - 1.12.2)
            if let (Some(natives_map), Some(classifiers)) = (
                lib.get("natives").and_then(|n| n.as_object()),
                lib.get("downloads")
                    .and_then(|d| d.get("classifiers"))
                    .and_then(|c| c.as_object()),
            ) {
                if let Some(classifier_tpl) = natives_map.get(os_name).and_then(|v| v.as_str()) {
                    let classifier_key = classifier_tpl.replace("${arch}", arch);
                    if let Some(native_art) = classifiers.get(&classifier_key) {
                        if let (Some(url), Some(rel)) = (
                            native_art.get("url").and_then(|v| v.as_str()),
                            native_art.get("path").and_then(|v| v.as_str()),
                        ) {
                            let dest = paths.libraries_dir().join(rel);
                            let sha1 = native_art
                                .get("sha1")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string());
                            lib_tasks.push(DownloadTask {
                                url: url.to_string(),
                                dest: dest.clone(),
                                sha1,
                                label: rel.to_string(),
                            });
                            native_jars.push(dest);
                        }
                    }
                }
            }
        }
    }

    // 4. Resolve active ModLoader (Vanilla / Fabric)
    let loader_impl = get_loader(instance.loader)?;
    let loader_patch = loader_impl
        .resolve_profile(client, &instance.mc_version, instance.loader_version.as_deref())
        .await?;

    for lib in loader_patch.libraries {
        let dest = paths.libraries_dir().join(&lib.path);
        lib_tasks.push(DownloadTask {
            url: lib.url,
            dest: dest.clone(),
            sha1: lib.sha1,
            label: lib.name,
        });
        if classpath_set.insert(dest.clone()) {
            classpath.push(dest);
        }
    }

    run_concurrent_downloads(
        client,
        lib_tasks,
        concurrency,
        &instance.id,
        "Downloading libraries & natives",
        &progress,
    )
    .await?;

    for jar in &native_jars {
        if jar.exists() {
            extract_native_jar(jar, &natives_dir)?;
        }
    }

    // Append client JAR last so loader overrides take precedence on classpath
    classpath.push(client_jar_path);

    // 5. Asset index & objects
    let asset_index_obj = version_json
        .get("assetIndex")
        .ok_or_else(|| LauncherError::Process("Missing assetIndex metadata".into()))?;
    let asset_index_id = asset_index_obj
        .get("id")
        .and_then(|v| v.as_str())
        .unwrap_or("legacy")
        .to_string();
    let asset_index_url = asset_index_obj
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| LauncherError::Process("Missing assetIndex URL".into()))?;
    let asset_index_sha1 = asset_index_obj.get("sha1").and_then(|v| v.as_str());
    let asset_index_path = paths
        .assets_indexes_dir()
        .join(format!("{asset_index_id}.json"));
    download_file_verified(client, asset_index_url, &asset_index_path, asset_index_sha1).await?;

    let index_json: Value = serde_json::from_str(&std::fs::read_to_string(&asset_index_path)?)?;
    let mut asset_tasks: Vec<DownloadTask> = Vec::new();
    if let Some(objects) = index_json.get("objects").and_then(|o| o.as_object()) {
        for (name, obj) in objects {
            let Some(hash) = obj.get("hash").and_then(|v| v.as_str()) else {
                continue;
            };
            if hash.len() < 2 {
                continue;
            }
            let prefix = &hash[..2];
            let dest = paths.assets_objects_dir().join(prefix).join(hash);
            let url = format!("https://resources.download.minecraft.net/{prefix}/{hash}");
            asset_tasks.push(DownloadTask {
                url,
                dest,
                sha1: Some(hash.to_string()),
                label: name.clone(),
            });
        }
    }

    run_concurrent_downloads(
        client,
        asset_tasks,
        concurrency,
        &instance.id,
        "Syncing game assets",
        &progress,
    )
    .await?;

    let main_class = loader_patch.main_class.unwrap_or_else(|| {
        version_json
            .get("mainClass")
            .and_then(|v| v.as_str())
            .unwrap_or("net.minecraft.client.main.Main")
            .to_string()
    });

    let legacy_minecraft_args = version_json
        .get("minecraftArguments")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut modern_game_args = extract_argument_list(
        version_json.get("arguments").and_then(|a| a.get("game")),
        os_name,
        arch,
    );
    modern_game_args.extend(loader_patch.extra_game_args);

    let mut modern_jvm_args = extract_argument_list(
        version_json.get("arguments").and_then(|a| a.get("jvm")),
        os_name,
        arch,
    );
    modern_jvm_args.extend(loader_patch.extra_jvm_args);

    progress(DownloadProgressEvent {
        instance_id: instance.id.clone(),
        stage: "Ready to launch".into(),
        current: 1,
        total: 1,
        current_file: "Complete".into(),
        bytes_downloaded: 0,
        done: true,
    });

    Ok(ResolvedLaunchBundle {
        main_class,
        version_id: instance.mc_version.clone(),
        asset_index_id,
        assets_dir: paths.assets_dir(),
        natives_dir,
        classpath,
        java_major_version,
        legacy_minecraft_args,
        modern_game_args,
        modern_jvm_args,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sha1_verification_works() {
        let mut hasher = Sha1::new();
        hasher.update(b"loser-launcher");
        let expected = hex::encode(hasher.finalize());
        assert!(verify_sha1_bytes(b"loser-launcher", &expected));
        assert!(!verify_sha1_bytes(b"other", &expected));
    }

    #[test]
    fn evaluates_mojang_os_rules() {
        let rules = json!([
            { "action": "allow" },
            { "action": "disallow", "os": { "name": "osx" } }
        ]);
        assert!(rules_allow_os(Some(&rules), "linux", "64"));
        assert!(rules_allow_os(Some(&rules), "windows", "64"));
        assert!(!rules_allow_os(Some(&rules), "osx", "64"));

        let linux_only = json!([
            { "action": "allow", "os": { "name": "linux" } }
        ]);
        assert!(rules_allow_os(Some(&linux_only), "linux", "64"));
        assert!(!rules_allow_os(Some(&linux_only), "windows", "64"));
    }
}
