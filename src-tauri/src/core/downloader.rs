use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha1::{Digest, Sha1};
use uuid::Uuid;

use crate::core::events::{DownloadProgressEvent, ProgressSink};
use crate::core::instances::Instance;
use crate::core::java::required_java_for_loader;
use crate::core::loaders::{get_loader, maven_artifact_key, maven_coord_to_path, ModLoaderKind};
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

pub const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MAVEN_CENTRAL_BASE: &str = "https://repo1.maven.org/maven2";
const ORNITHE_SLF4J_COORDS: [&str; 2] = [
    "org.slf4j:slf4j-api:2.0.17",
    "org.slf4j:slf4j-simple:2.0.17",
];
const ORNITHE_FASTUTIL_COORD: &str = "it.unimi.dsi:fastutil:8.5.12";
const USER_AGENT: &str = concat!("LoserLauncher/", env!("CARGO_PKG_VERSION"));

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

pub fn current_os_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86") {
        "x86"
    } else {
        "x86_64"
    }
}

/// Evaluate Mojang library/argument OS rules array.
pub fn rules_allow_os(rules: Option<&Value>, os_name: &str, os_arch: &str) -> bool {
    let Some(arr) = rules.and_then(|v| v.as_array()) else {
        return true;
    };
    if arr.is_empty() {
        return true;
    }

    let mut allowed = false;
    for rule in arr {
        let action = rule
            .get("action")
            .and_then(|v| v.as_str())
            .unwrap_or("allow");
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
                    .map(|a| match a {
                        "x86" => os_arch == "x86" || os_arch == "32",
                        "x86_64" | "amd64" => os_arch == "x86_64" || os_arch == "64",
                        "arm64" | "aarch64" => os_arch == "arm64",
                        other => other == os_arch,
                    })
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

async fn write_atomic_async(dest: &Path, bytes: &[u8]) -> LauncherResult<()> {
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let mut tmp_name = dest.file_name().unwrap_or_default().to_os_string();
    tmp_name.push(format!(".{}.tmp", Uuid::new_v4()));
    let tmp = dest.with_file_name(tmp_name);
    if let Err(err) = tokio::fs::write(&tmp, bytes).await {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(err.into());
    }
    if let Err(err) = tokio::fs::rename(&tmp, dest).await {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(err.into());
    }
    Ok(())
}

pub async fn fetch_minecraft_versions(
    client: &reqwest::Client,
) -> LauncherResult<Vec<MinecraftVersionInfo>> {
    let data: Value = client
        .get(MOJANG_MANIFEST_URL)
        .header("User-Agent", USER_AGENT)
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
                return Ok(tokio::fs::metadata(dest).await?.len());
            }
        } else {
            return Ok(tokio::fs::metadata(dest).await?.len());
        }
    }

    let mut last_err = None;
    for attempt in 0..3 {
        let result = async {
            let bytes = client
                .get(url)
                .header("User-Agent", USER_AGENT)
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

            write_atomic_async(dest, &bytes).await?;
            Ok::<u64, LauncherError>(bytes.len() as u64)
        }
        .await;

        match result {
            Ok(len) => return Ok(len),
            Err(err) => {
                last_err = Some(err);
                if attempt < 2 {
                    tokio::time::sleep(std::time::Duration::from_millis(
                        350 * (attempt + 1) as u64,
                    ))
                    .await;
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| LauncherError::Process(format!("Failed to download {url}"))))
}

async fn load_or_fetch_json_cached(
    client: &reqwest::Client,
    url: &str,
    cache_path: &Path,
    expected_sha1: Option<&str>,
) -> LauncherResult<Value> {
    if cache_path.exists() {
        if let Ok(raw) = tokio::fs::read_to_string(cache_path).await {
            if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
                if expected_sha1
                    .map(|sha| verify_sha1_bytes(raw.as_bytes(), sha))
                    .unwrap_or(true)
                {
                    return Ok(parsed);
                }
            }
        }
        let _ = tokio::fs::remove_file(cache_path).await;
    }

    let bytes = client
        .get(url)
        .header("User-Agent", USER_AGENT)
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
                file: cache_path.to_string_lossy().to_string(),
                expected: expected.to_string(),
                actual,
            });
        }
    }

    let parsed: Value = serde_json::from_slice(&bytes)?;
    write_atomic_async(cache_path, &bytes).await?;
    Ok(parsed)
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
            let n =
                download_file_verified(&client_inner, &task.url, &task.dest, task.sha1.as_deref())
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
        if entry.is_dir() || entry.name()?.starts_with("META-INF/") {
            continue;
        }
        let Some(safe_path) = entry.enclosed_name() else {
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

fn extract_argument_list(node: Option<&Value>, os_name: &str, os_arch: &str) -> Vec<String> {
    let Some(arr) = node.and_then(|v| v.as_array()) else {
        return vec![];
    };
    let mut out = Vec::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            out.push(s.to_string());
        } else if let Some(obj) = item.as_object() {
            if !rules_allow_os(obj.get("rules"), os_name, os_arch) {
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

#[derive(Debug, Clone)]
pub struct ResolvedLibraryEntry {
    pub artifact_task: Option<DownloadTask>,
    pub classpath_path: Option<PathBuf>,
    pub native_task: Option<DownloadTask>,
    pub native_jar: Option<PathBuf>,
}

/// Resolve a single Mojang/loader library JSON object into optional base artifact
/// and legacy OS native classifier tasks.
///
/// For natives-only libraries (where `downloads` is present with no `artifact`, or
/// `natives` is set without `downloads.artifact`), no base Maven JAR URL or classpath
/// entry is synthesized. The Maven fallback URL is only constructed when `downloads`
/// itself is absent and the library is not marked as having `natives`.
pub fn resolve_library_entry(
    lib: &Value,
    libraries_dir: &Path,
    os_name: &str,
    os_arch: &str,
    arch_bits: &str,
    overridden_by_loader: bool,
) -> Option<ResolvedLibraryEntry> {
    if !rules_allow_os(lib.get("rules"), os_name, os_arch) {
        return None;
    }

    let mut artifact_task = None;
    let mut classpath_path = None;
    let mut native_task = None;
    let mut native_jar = None;

    let downloads = lib.get("downloads").filter(|d| !d.is_null());
    let artifact = downloads
        .and_then(|d| d.get("artifact"))
        .filter(|a| !a.is_null());
    let has_natives = lib.get("natives").is_some_and(|n| !n.is_null());

    if !overridden_by_loader {
        if let Some(artifact) = artifact {
            if let (Some(url), Some(rel)) = (
                artifact.get("url").and_then(|v| v.as_str()),
                artifact.get("path").and_then(|v| v.as_str()),
            ) {
                let dest = libraries_dir.join(rel);
                let sha1 = artifact
                    .get("sha1")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                artifact_task = Some(DownloadTask {
                    url: url.to_string(),
                    dest: dest.clone(),
                    sha1,
                    label: rel.to_string(),
                });
                classpath_path = Some(dest);
            }
        } else if downloads.is_none() && !has_natives {
            if let Some(name) = lib.get("name").and_then(|v| v.as_str()) {
                if let Ok(rel) = maven_coord_to_path(name) {
                    let url = format!(
                        "{}/{}",
                        lib.get("url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("https://libraries.minecraft.net")
                            .trim_end_matches('/'),
                        rel
                    );
                    let dest = libraries_dir.join(&rel);
                    artifact_task = Some(DownloadTask {
                        url,
                        dest: dest.clone(),
                        sha1: None,
                        label: rel,
                    });
                    classpath_path = Some(dest);
                }
            }
        }
    }

    // Legacy classifiers natives (1.8.9 - 1.12.2)
    if let (Some(natives_map), Some(classifiers)) = (
        lib.get("natives").and_then(|n| n.as_object()),
        downloads
            .and_then(|d| d.get("classifiers"))
            .and_then(|c| c.as_object()),
    ) {
        if let Some(classifier_tpl) = natives_map.get(os_name).and_then(|v| v.as_str()) {
            let classifier_key = classifier_tpl.replace("${arch}", arch_bits);
            if let Some(native_art) = classifiers.get(&classifier_key) {
                if let (Some(url), Some(rel)) = (
                    native_art.get("url").and_then(|v| v.as_str()),
                    native_art.get("path").and_then(|v| v.as_str()),
                ) {
                    let dest = libraries_dir.join(rel);
                    let sha1 = native_art
                        .get("sha1")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    native_task = Some(DownloadTask {
                        url: url.to_string(),
                        dest: dest.clone(),
                        sha1,
                        label: rel.to_string(),
                    });
                    native_jar = Some(dest);
                }
            }
        }
    }

    Some(ResolvedLibraryEntry {
        artifact_task,
        classpath_path,
        native_task,
        native_jar,
    })
}

/// Return Maven Central download tasks for compatibility libraries missing from an Ornithe
/// instance's merged classpath (e.g. SLF4J and FastUtil on legacy Minecraft 1.8.9).
pub fn ornithe_missing_compat_tasks(
    loader: ModLoaderKind,
    merged_lib_keys: &HashSet<String>,
    libraries_dir: &Path,
) -> Vec<DownloadTask> {
    if loader != ModLoaderKind::Ornithe {
        return Vec::new();
    }
    let mut tasks = Vec::new();
    let mut push_coord = |coord: &str| {
        if let Ok(rel) = maven_coord_to_path(coord) {
            tasks.push(DownloadTask {
                url: format!("{MAVEN_CENTRAL_BASE}/{rel}"),
                dest: libraries_dir.join(&rel),
                sha1: None,
                label: rel,
            });
        }
    };
    if !merged_lib_keys.contains("org.slf4j:slf4j-api") {
        for coord in ORNITHE_SLF4J_COORDS {
            push_coord(coord);
        }
    }
    if !merged_lib_keys.contains("it.unimi.dsi:fastutil") {
        push_coord(ORNITHE_FASTUTIL_COORD);
    }
    tasks
}

pub async fn prepare_instance_files(
    client: &reqwest::Client,
    paths: &AppPaths,
    instance: &Instance,
    concurrency: usize,
    progress: ProgressSink,
) -> LauncherResult<ResolvedLaunchBundle> {
    let os_name = current_os_name();
    let arch_bits = current_arch_bits();
    let os_arch = current_os_arch();

    progress(DownloadProgressEvent {
        instance_id: instance.id.clone(),
        stage: "Fetching version manifest".into(),
        current: 0,
        total: 1,
        current_file: instance.mc_version.clone(),
        bytes_downloaded: 0,
        done: false,
    });

    // 1. Fetch & cache Mojang version JSON (auto-recovers corrupt cache)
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
    tokio::fs::create_dir_all(&version_dir).await?;
    let version_json_path = version_dir.join(format!("{}.json", instance.mc_version));
    let version_json =
        load_or_fetch_json_cached(client, &meta.url, &version_json_path, None).await?;

    // Required Java major version (legacy versions omit javaVersion -> Java 8; Ornithe requires 17+)
    let manifest_java_major = version_json
        .get("javaVersion")
        .and_then(|j| j.get("majorVersion"))
        .and_then(|v| v.as_u64())
        .unwrap_or(8) as u32;
    let java_major_version = required_java_for_loader(manifest_java_major, instance.loader);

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

    // 3. Resolve ModLoader (Vanilla / Fabric / Ornithe) BEFORE assembling vanilla libraries
    // so loader-provided libraries take classpath precedence and avoid duplicate downloads.
    let loader_impl = get_loader(instance.loader);
    let loader_patch = loader_impl
        .resolve_profile(
            client,
            &instance.mc_version,
            instance.loader_version.as_deref(),
        )
        .await?;

    let natives_dir = PathBuf::from(&instance.game_dir)
        .join("natives")
        .join(&instance.mc_version);
    tokio::fs::create_dir_all(&natives_dir).await?;

    let mut lib_tasks: Vec<DownloadTask> = Vec::new();
    let mut seen_lib_dests: HashSet<PathBuf> = HashSet::new();
    let mut native_jars: Vec<PathBuf> = Vec::new();
    let mut seen_native_jars: HashSet<PathBuf> = HashSet::new();
    let mut classpath_set: HashSet<PathBuf> = HashSet::new();
    let mut classpath: Vec<PathBuf> = Vec::new();
    let mut loader_lib_keys: HashSet<String> = HashSet::new();

    for lib in loader_patch.libraries {
        if let Some(key) = maven_artifact_key(&lib.name) {
            loader_lib_keys.insert(key);
        }
        let dest = paths.libraries_dir().join(&lib.path);
        if seen_lib_dests.insert(dest.clone()) {
            lib_tasks.push(DownloadTask {
                url: lib.url,
                dest: dest.clone(),
                sha1: lib.sha1,
                label: lib.name,
            });
        }
        if classpath_set.insert(dest.clone()) {
            classpath.push(dest);
        }
    }

    // 4. Mojang libraries & OS natives (skipping main artifacts overridden by the loader)
    let mut merged_lib_keys = loader_lib_keys.clone();
    let libraries_dir = paths.libraries_dir();
    if let Some(libs) = version_json.get("libraries").and_then(|l| l.as_array()) {
        for lib in libs {
            let overridden_by_loader = lib
                .get("name")
                .and_then(|v| v.as_str())
                .and_then(maven_artifact_key)
                .map(|key| loader_lib_keys.contains(&key))
                .unwrap_or(false);

            let Some(resolved) = resolve_library_entry(
                lib,
                &libraries_dir,
                os_name,
                os_arch,
                arch_bits,
                overridden_by_loader,
            ) else {
                continue;
            };

            if resolved.artifact_task.is_some() || resolved.classpath_path.is_some() {
                if let Some(key) = lib
                    .get("name")
                    .and_then(|v| v.as_str())
                    .and_then(maven_artifact_key)
                {
                    merged_lib_keys.insert(key);
                }
            }

            if let Some(task) = resolved.artifact_task {
                if seen_lib_dests.insert(task.dest.clone()) {
                    lib_tasks.push(task);
                }
            }
            if let Some(cp) = resolved.classpath_path {
                if classpath_set.insert(cp.clone()) {
                    classpath.push(cp);
                }
            }
            if let Some(task) = resolved.native_task {
                if seen_lib_dests.insert(task.dest.clone()) {
                    lib_tasks.push(task);
                }
            }
            if let Some(jar) = resolved.native_jar {
                if seen_native_jars.insert(jar.clone()) {
                    native_jars.push(jar);
                }
            }
        }
    }

    // Legacy MC versions (e.g. 1.8.9) omit SLF4J and FastUtil, which modern Ornithe mods require.
    for task in ornithe_missing_compat_tasks(instance.loader, &merged_lib_keys, &libraries_dir) {
        let dest = task.dest.clone();
        if seen_lib_dests.insert(dest.clone()) {
            lib_tasks.push(task);
        }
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

    if !native_jars.is_empty() {
        let natives_dir_bg = natives_dir.clone();
        tokio::task::spawn_blocking(move || -> LauncherResult<()> {
            for jar in &native_jars {
                if jar.exists() {
                    extract_native_jar(jar, &natives_dir_bg)?;
                }
            }
            Ok(())
        })
        .await
        .map_err(|e| LauncherError::Process(format!("Native extraction task failed: {e}")))??;
    }

    // Append client JAR last so loader overrides take precedence on classpath
    classpath.push(client_jar_path);

    // 5. Asset index & objects (auto-recovers corrupt cache, deduplicates shared hashes)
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
    let index_json =
        load_or_fetch_json_cached(client, asset_index_url, &asset_index_path, asset_index_sha1)
            .await?;

    let mut asset_tasks: Vec<DownloadTask> = Vec::new();
    let mut seen_asset_dests: HashSet<PathBuf> = HashSet::new();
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
            if seen_asset_dests.insert(dest.clone()) {
                let url = format!("https://resources.download.minecraft.net/{prefix}/{hash}");
                asset_tasks.push(DownloadTask {
                    url,
                    dest,
                    sha1: Some(hash.to_string()),
                    label: name.clone(),
                });
            }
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
        os_arch,
    );
    modern_game_args.extend(loader_patch.extra_game_args);

    let mut modern_jvm_args = extract_argument_list(
        version_json.get("arguments").and_then(|a| a.get("jvm")),
        os_name,
        os_arch,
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
    fn evaluates_mojang_os_and_arch_rules() {
        let rules = json!([
            { "action": "allow" },
            { "action": "disallow", "os": { "name": "osx" } }
        ]);
        assert!(rules_allow_os(Some(&rules), "linux", "x86_64"));
        assert!(rules_allow_os(Some(&rules), "windows", "x86_64"));
        assert!(!rules_allow_os(Some(&rules), "osx", "x86_64"));

        let linux_only = json!([
            { "action": "allow", "os": { "name": "linux" } }
        ]);
        assert!(rules_allow_os(Some(&linux_only), "linux", "x86_64"));
        assert!(!rules_allow_os(Some(&linux_only), "windows", "x86_64"));

        let arm_only = json!([
            { "action": "allow", "os": { "name": "linux", "arch": "arm64" } }
        ]);
        assert!(rules_allow_os(Some(&arm_only), "linux", "arm64"));
        assert!(!rules_allow_os(Some(&arm_only), "linux", "x86_64"));
    }

    #[test]
    fn natives_only_library_skips_base_jar_and_resolves_arch_classifier() {
        let native_path =
            "tv/twitch/twitch-platform/6.5/twitch-platform-6.5-natives-windows-64.jar";
        let native_url = format!("https://libraries.minecraft.net/{native_path}");
        let native_sha1 = "206c4ccaecdbcfd2a1631150c69a97bbc9c20c11";

        for lib in [
            json!({
                "name": "tv.twitch:twitch-platform:6.5",
                "natives": {
                    "windows": "natives-windows-${arch}"
                },
                "downloads": {
                    "classifiers": {
                        "natives-windows-64": {
                            "path": native_path,
                            "sha1": native_sha1,
                            "url": native_url
                        }
                    }
                }
            }),
            json!({
                "name": "tv.twitch:twitch-platform:6.5",
                "natives": {
                    "windows": "natives-windows-${arch}"
                },
                "downloads": {
                    "artifact": null,
                    "classifiers": {
                        "natives-windows-64": {
                            "path": native_path,
                            "sha1": native_sha1,
                            "url": native_url
                        }
                    }
                }
            }),
        ] {
            let resolved =
                resolve_library_entry(&lib, Path::new("/libs"), "windows", "x86_64", "64", false)
                    .expect("library should match windows");
            assert!(resolved.artifact_task.is_none());
            assert!(resolved.classpath_path.is_none());

            let task = resolved
                .native_task
                .expect("64-bit native classifier should be queued");
            assert_eq!(task.url, native_url);
            assert_eq!(task.sha1.as_deref(), Some(native_sha1));
            assert_eq!(task.dest, Path::new("/libs").join(native_path));
            assert_eq!(
                resolved.native_jar,
                Some(Path::new("/libs").join(native_path))
            );
        }

        // Loader-style library without `downloads` should still synthesize Maven fallback URL.
        let loader_lib = json!({
            "name": "net.fabricmc:sponge-mixin:0.15.2+mixin.0.8.7",
            "url": "https://maven.fabricmc.net/"
        });
        let resolved_loader = resolve_library_entry(
            &loader_lib,
            Path::new("/libs"),
            "windows",
            "x86_64",
            "64",
            false,
        )
        .expect("loader library should resolve");
        let task = resolved_loader
            .artifact_task
            .expect("Maven fallback task should be created");
        assert_eq!(
            task.url,
            "https://maven.fabricmc.net/net/fabricmc/sponge-mixin/0.15.2+mixin.0.8.7/sponge-mixin-0.15.2+mixin.0.8.7.jar"
        );
        assert_eq!(resolved_loader.classpath_path, Some(task.dest));
    }

    #[test]
    fn injects_ornithe_compat_libs_only_when_missing() {
        let libs_dir = Path::new("/libs");
        let empty: HashSet<String> = HashSet::new();

        let injected = ornithe_missing_compat_tasks(ModLoaderKind::Ornithe, &empty, libs_dir);
        assert_eq!(injected.len(), 3);
        assert_eq!(
            injected[0].url,
            "https://repo1.maven.org/maven2/org/slf4j/slf4j-api/2.0.17/slf4j-api-2.0.17.jar"
        );
        assert_eq!(
            injected[0].dest,
            libs_dir.join("org/slf4j/slf4j-api/2.0.17/slf4j-api-2.0.17.jar")
        );
        assert_eq!(
            injected[1].url,
            "https://repo1.maven.org/maven2/org/slf4j/slf4j-simple/2.0.17/slf4j-simple-2.0.17.jar"
        );
        assert_eq!(
            injected[1].dest,
            libs_dir.join("org/slf4j/slf4j-simple/2.0.17/slf4j-simple-2.0.17.jar")
        );
        assert_eq!(
            injected[2].url,
            "https://repo1.maven.org/maven2/it/unimi/dsi/fastutil/8.5.12/fastutil-8.5.12.jar"
        );
        assert_eq!(
            injected[2].dest,
            libs_dir.join("it/unimi/dsi/fastutil/8.5.12/fastutil-8.5.12.jar")
        );

        let mut with_fastutil_only = HashSet::new();
        with_fastutil_only.insert("it.unimi.dsi:fastutil".to_string());
        let slf4j_only =
            ornithe_missing_compat_tasks(ModLoaderKind::Ornithe, &with_fastutil_only, libs_dir);
        assert_eq!(slf4j_only.len(), 2);
        assert!(slf4j_only.iter().all(|t| t.label.contains("slf4j")));

        let mut with_both = HashSet::new();
        with_both.insert("org.slf4j:slf4j-api".to_string());
        with_both.insert("it.unimi.dsi:fastutil".to_string());
        assert!(
            ornithe_missing_compat_tasks(ModLoaderKind::Ornithe, &with_both, libs_dir).is_empty()
        );

        assert!(ornithe_missing_compat_tasks(ModLoaderKind::Vanilla, &empty, libs_dir).is_empty());
        assert!(ornithe_missing_compat_tasks(ModLoaderKind::Fabric, &empty, libs_dir).is_empty());
    }

    #[test]
    fn loader_log4j_2_17_1_overrides_vanilla_2_0_beta9() {
        let mut patch = crate::core::loaders::LoaderProfilePatch::default();
        crate::core::loaders::ensure_ornithe_log4j_overrides(&mut patch);
        let loader_lib_keys: HashSet<String> = patch
            .libraries
            .iter()
            .filter_map(|lib| maven_artifact_key(&lib.name))
            .collect();

        for name in [
            "org.apache.logging.log4j:log4j-api:2.0-beta9",
            "org.apache.logging.log4j:log4j-core:2.0-beta9",
        ] {
            let lib = json!({ "name": name });
            let overridden = lib
                .get("name")
                .and_then(|v| v.as_str())
                .and_then(maven_artifact_key)
                .map(|k| loader_lib_keys.contains(&k))
                .unwrap_or(false);
            assert!(overridden, "expected {name} to be overridden by loader");

            let resolved = resolve_library_entry(
                &lib,
                Path::new("/libs"),
                "windows",
                "x86_64",
                "64",
                overridden,
            )
            .expect("library entry should evaluate");
            assert!(resolved.artifact_task.is_none());
            assert!(resolved.classpath_path.is_none());
        }
    }

    #[test]
    fn loader_gson_2_10_1_overrides_vanilla_2_2_4() {
        let mut patch = crate::core::loaders::LoaderProfilePatch::default();
        crate::core::loaders::ensure_ornithe_gson_override(&mut patch);
        let loader_lib_keys: HashSet<String> = patch
            .libraries
            .iter()
            .filter_map(|lib| maven_artifact_key(&lib.name))
            .collect();

        let lib = json!({ "name": "com.google.code.gson:gson:2.2.4" });
        let overridden = lib
            .get("name")
            .and_then(|v| v.as_str())
            .and_then(maven_artifact_key)
            .map(|k| loader_lib_keys.contains(&k))
            .unwrap_or(false);
        assert!(overridden, "expected gson:2.2.4 to be overridden by loader");

        let resolved = resolve_library_entry(
            &lib,
            Path::new("/libs"),
            "windows",
            "x86_64",
            "64",
            overridden,
        )
        .expect("library entry should evaluate");
        assert!(resolved.artifact_task.is_none());
        assert!(resolved.classpath_path.is_none());
    }
}
