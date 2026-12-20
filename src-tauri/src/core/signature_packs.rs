use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};

use crate::commands::AppState;
use crate::core::downloader::download_file_verified;
use crate::core::events::{ConsoleLogEvent, ConsoleSink, LogLevel};
use crate::core::instances::{validate_safe_filename, CreateInstanceRequest, InstalledMod, Instance};
use crate::core::loaders::{get_loader, ModLoaderKind};
use crate::core::settings::load_settings;
use crate::error::{LauncherError, LauncherResult};

const SIGNATURE_PACKS_JSON: &str = include_str!("../../resources/signature_packs.json");
const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const USER_AGENT: &str = "LoserLauncher/0.1.0 (https://github.com/NaiiJea/Loser-Launcher)";
const MAX_PACK_MODS: usize = 128;

#[derive(Debug, Clone, Deserialize)]
struct RawSignatureMod {
    slug: String,
    required: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct RawSignaturePack {
    id: String,
    name: String,
    tag: String,
    mc_version: String,
    loader: String,
    recommended_ram_mb: u32,
    mods: Vec<RawSignatureMod>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignatureModSpec {
    pub slug: String,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignaturePack {
    pub id: String,
    pub name: String,
    pub tag: String,
    pub mc_version: String,
    pub loader: String,
    pub recommended_ram_mb: u32,
    pub mods: Vec<SignatureModSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignatureProgressEvent {
    pub pack_id: String,
    pub step: String,
    pub current: usize,
    pub total: usize,
    pub percent: u8,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallSignaturePackResult {
    pub instance: Instance,
    pub installed_mods: Vec<InstalledMod>,
    pub skipped_optional: Vec<String>,
}

#[derive(Debug, Clone)]
struct ModQueueEntry {
    /// Slug or Modrinth project_id
    id_or_slug: String,
    /// True if `id_or_slug` is a project ID or slug (false if it's only a fallback version_id)
    has_project_id: bool,
    /// Optional pinned version_id from a required dependency entry
    version_id: Option<String>,
    /// Display label for progress UI
    label: String,
    required: bool,
    /// If this entry is a dependency of an optional mod, track parent (label, jar_path) for clean rollback
    parent_optional_file: Option<(String, PathBuf)>,
}

pub fn load_signature_packs() -> LauncherResult<Vec<SignaturePack>> {
    let raw: Vec<RawSignaturePack> = serde_json::from_str(SIGNATURE_PACKS_JSON)?;
    Ok(raw
        .into_iter()
        .map(|p| SignaturePack {
            id: p.id,
            name: p.name,
            tag: p.tag,
            mc_version: p.mc_version,
            loader: p.loader,
            recommended_ram_mb: p.recommended_ram_mb,
            mods: p
                .mods
                .into_iter()
                .map(|m| SignatureModSpec {
                    slug: m.slug,
                    required: m.required,
                })
                .collect(),
        })
        .collect())
}

pub fn parse_loader_kind(loader: &str) -> LauncherResult<ModLoaderKind> {
    match loader.trim().to_lowercase().as_str() {
        "vanilla" => Ok(ModLoaderKind::Vanilla),
        "fabric" => Ok(ModLoaderKind::Fabric),
        "ornithe" => Ok(ModLoaderKind::Ornithe),
        "forge" => Ok(ModLoaderKind::Forge),
        "neoforge" => Ok(ModLoaderKind::NeoForge),
        other => Err(LauncherError::Unsupported(format!(
            "Unsupported signature pack loader '{other}'"
        ))),
    }
}

/// Pure helper extracting `(project_id, version_id)` for all Modrinth dependencies
/// with `dependency_type == "required"`.
pub fn extract_required_dependencies(version_json: &Value) -> Vec<(Option<String>, Option<String>)> {
    let Some(deps) = version_json.get("dependencies").and_then(|d| d.as_array()) else {
        return vec![];
    };
    deps.iter()
        .filter(|d| d.get("dependency_type").and_then(|t| t.as_str()) == Some("required"))
        .filter_map(|d| {
            let project_id = d
                .get("project_id")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let version_id = d
                .get("version_id")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            if project_id.is_some() || version_id.is_some() {
                Some((project_id, version_id))
            } else {
                None
            }
        })
        .collect()
}

/// On Ornithe, mods like AxolotlClient still list Modrinth project `fabric-api` (`P7dR8mSH`)
/// as a required dependency even though Ornithe Standard Libraries (`osl`, `EHGtwpJv`) provides it.
pub fn remap_ornithe_dep<'a>(loader_slug: &str, id_or_slug: &'a str) -> &'a str {
    if loader_slug.eq_ignore_ascii_case("ornithe")
        && (id_or_slug == "P7dR8mSH" || id_or_slug.eq_ignore_ascii_case("fabric-api"))
    {
        return "EHGtwpJv";
    }
    id_or_slug
}

pub fn build_modrinth_version_url(
    client: &reqwest::Client,
    project_id_or_slug: &str,
    mc_version: &str,
    loader_slug: &str,
) -> LauncherResult<reqwest::RequestBuilder> {
    let query_url = format!(
        "{MODRINTH_API_BASE}/project/{}/version",
        urlencoding::encode(project_id_or_slug)
    );
    Ok(client
        .get(&query_url)
        .header("User-Agent", USER_AGENT)
        .query(&[
            ("loaders", serde_json::to_string(&vec![loader_slug])?),
            ("game_versions", serde_json::to_string(&vec![mc_version])?),
        ]))
}

async fn resolve_modrinth_version(
    client: &reqwest::Client,
    entry: &ModQueueEntry,
    mc_version: &str,
    loader_slug: &str,
) -> LauncherResult<Option<Value>> {
    // If a dependency pinned an exact version_id, try fetching it first and verify compatibility.
    if let Some(vid) = entry.version_id.as_deref() {
        let res = client
            .get(format!("{MODRINTH_API_BASE}/version/{}", urlencoding::encode(vid)))
            .header("User-Agent", USER_AGENT)
            .send()
            .await?;
        if res.status().is_success() {
            let ver: Value = res.json().await?;
            let gv_ok = ver
                .get("game_versions")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().any(|g| g.as_str() == Some(mc_version)))
                .unwrap_or(true);
            let loader_ok = ver
                .get("loaders")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .any(|l| l.as_str().map(|s| s.eq_ignore_ascii_case(loader_slug)).unwrap_or(false))
                })
                .unwrap_or(true);
            if gv_ok && loader_ok {
                return Ok(Some(ver));
            }
        }
        if !entry.has_project_id {
            return Ok(None);
        }
    }

    let req = build_modrinth_version_url(client, &entry.id_or_slug, mc_version, loader_slug)?;
    let res = req.send().await?;

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let versions: Vec<Value> = res.error_for_status()?.json().await?;
    Ok(versions.into_iter().next())
}

fn emit_progress(app: &AppHandle, pack_id: &str, step: String, current: usize, total: usize, done: bool) {
    let pct = if done {
        100
    } else if total == 0 {
        0
    } else {
        ((current as f64 / total as f64) * 100.0).round().clamp(0.0, 99.0) as u8
    };
    let _ = app.emit(
        "signature:progress",
        SignatureProgressEvent {
            pack_id: pack_id.to_string(),
            step,
            current,
            total,
            percent: pct,
            done,
        },
    );
}

#[tauri::command]
pub fn get_signature_packs() -> LauncherResult<Vec<SignaturePack>> {
    load_signature_packs()
}

#[tauri::command]
pub async fn install_signature_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    pack_id: String,
    include_optional: bool,
) -> LauncherResult<InstallSignaturePackResult> {
    let pack = load_signature_packs()?
        .into_iter()
        .find(|p| p.id == pack_id)
        .ok_or_else(|| LauncherError::NotFound(format!("Signature pack '{pack_id}' not found")))?;

    let loader_kind = parse_loader_kind(&pack.loader)?;
    let loader_slug = pack.loader.trim().to_lowercase();
    let settings = load_settings(&state.paths)?;

    emit_progress(
        &app,
        &pack.id,
        format!("Resolving {} loader", loader_kind.as_str()),
        0,
        1,
        false,
    );

    let loader_version = match get_loader(loader_kind) {
        Ok(loader_impl) => loader_impl
            .list_loader_versions(&state.http, &pack.mc_version)
            .await
            .ok()
            .and_then(|list| {
                list.iter()
                    .find(|v| v.stable)
                    .or_else(|| list.first())
                    .map(|v| v.version.clone())
            }),
        Err(_) => None,
    };

    // Reuse existing instance if this signature pack was already created, else create isolated dir
    let existing = state
        .instances
        .list()?
        .into_iter()
        .find(|i| i.signature_pack_id.as_deref() == Some(pack.id.as_str()));

    let (instance, created_new) = match existing {
        Some(inst) => (inst, false),
        None => {
            let ram_max = pack.recommended_ram_mb;
            let ram_min = (ram_max / 2).max(1024).min(ram_max);
            let inst = state.instances.create(CreateInstanceRequest {
                name: pack.name.clone(),
                mc_version: pack.mc_version.clone(),
                loader: loader_kind,
                loader_version,
                ram_min_mb: ram_min,
                ram_max_mb: ram_max,
                jvm_args: settings.default_jvm_args,
                width: Some(1280),
                height: Some(720),
                signature_pack_id: Some(pack.id.clone()),
            })?;
            (inst, true)
        }
    };

    let mods_dir = Path::new(&instance.game_dir).join("mods");
    std::fs::create_dir_all(&mods_dir)?;

    let mut queue: VecDeque<ModQueueEntry> = VecDeque::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for m in &pack.mods {
        if m.required || include_optional {
            let remapped = remap_ornithe_dep(&loader_slug, &m.slug);
            let key = remapped.to_lowercase();
            if seen_keys.insert(key) {
                queue.push_back(ModQueueEntry {
                    id_or_slug: remapped.to_string(),
                    has_project_id: true,
                    version_id: None,
                    label: m.slug.clone(),
                    required: m.required,
                    parent_optional_file: None,
                });
            }
        }
    }

    let mut total_planned = queue.len();
    let mut processed = 0usize;
    let mut installed_mods: Vec<InstalledMod> = Vec::new();
    let mut skipped_optional: Vec<String> = Vec::new();
    let mut skipped_set: HashSet<String> = HashSet::new();

    let console_app = app.clone();
    let c_sink: ConsoleSink = Arc::new(move |ev: ConsoleLogEvent| {
        let _ = console_app.emit("console-log", ev);
    });

    while let Some(entry) = queue.pop_front() {
        processed += 1;
        if processed > MAX_PACK_MODS {
            if created_new {
                let _ = state.instances.delete(&instance.id);
            }
            return Err(LauncherError::Process(format!(
                "Signature pack dependency graph exceeded maximum limit ({MAX_PACK_MODS} mods)"
            )));
        }

        emit_progress(
            &app,
            &pack.id,
            format!("Downloading {} {}/{}", entry.label, processed, total_planned),
            processed,
            total_planned.max(1),
            false,
        );

        let skip_optional = |reason: &str,
                             skipped_optional: &mut Vec<String>,
                             skipped_set: &mut HashSet<String>,
                             installed_mods: &mut Vec<InstalledMod>| {
            if let Some((ref parent_label, ref parent_path)) = entry.parent_optional_file {
                let _ = std::fs::remove_file(parent_path);
                if let Some(fname) = parent_path.file_name().and_then(|n| n.to_str()) {
                    installed_mods.retain(|m| m.file_name != fname);
                }
                if skipped_set.insert(parent_label.to_lowercase()) {
                    skipped_optional.push(parent_label.clone());
                }
            } else if skipped_set.insert(entry.label.to_lowercase()) {
                skipped_optional.push(entry.label.clone());
            }
            format!("[Signature Packs] Skipped optional mod '{}': {reason}", entry.label)
        };

        let version_opt = match resolve_modrinth_version(
            &state.http,
            &entry,
            &pack.mc_version,
            &loader_slug,
        )
        .await
        {
            Ok(v) => v,
            Err(err) => {
                if entry.required {
                    if created_new {
                        let _ = state.instances.delete(&instance.id);
                    }
                    return Err(err);
                }
                let warn_line = skip_optional(
                    &err.to_string(),
                    &mut skipped_optional,
                    &mut skipped_set,
                    &mut installed_mods,
                );
                state
                    .process
                    .push_log(
                        ConsoleLogEvent {
                            instance_id: instance.id.clone(),
                            stream: "launcher".into(),
                            level: LogLevel::WARN,
                            line: warn_line,
                            timestamp: Local::now().format("%H:%M:%S").to_string(),
                        },
                        &c_sink,
                    )
                    .await;
                continue;
            }
        };

        let Some(selected) = version_opt else {
            if entry.required {
                if created_new {
                    let _ = state.instances.delete(&instance.id);
                }
                return Err(LauncherError::NotFound(format!(
                    "Required mod '{}' has no compatible release for {} ({})",
                    entry.label, pack.mc_version, pack.loader
                )));
            }
            let warn_line = skip_optional(
                &format!("no {} build for {}", pack.loader, pack.mc_version),
                &mut skipped_optional,
                &mut skipped_set,
                &mut installed_mods,
            );
            state
                .process
                .push_log(
                    ConsoleLogEvent {
                        instance_id: instance.id.clone(),
                        stream: "launcher".into(),
                        level: LogLevel::WARN,
                        line: warn_line,
                        timestamp: Local::now().format("%H:%M:%S").to_string(),
                    },
                    &c_sink,
                )
                .await;
            continue;
        };

        // Deduplicate by resolved Modrinth project_id as well as slug
        if let Some(pid) = selected.get("project_id").and_then(|v| v.as_str()) {
            let pid_key = pid.to_lowercase();
            let entry_key = entry.id_or_slug.to_lowercase();
            if pid_key != entry_key && !seen_keys.insert(pid_key) {
                continue;
            }
        }

        // Download primary JAR (SHA-1 verified)
        let dl_result: LauncherResult<(String, PathBuf, u64)> = async {
            let files = selected
                .get("files")
                .and_then(|f| f.as_array())
                .ok_or_else(|| {
                    LauncherError::Process(format!("Missing files for '{}'", entry.label))
                })?;
            let primary = files
                .iter()
                .find(|f| f.get("primary").and_then(|p| p.as_bool()).unwrap_or(false))
                .or_else(|| files.first())
                .ok_or_else(|| {
                    LauncherError::NotFound(format!(
                        "No downloadable file for '{}'",
                        entry.label
                    ))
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

            let dest = mods_dir.join(file_name);
            let size_bytes = download_file_verified(&state.http, dl_url, &dest, sha1).await?;
            Ok((file_name.to_string(), dest, size_bytes))
        }
        .await;

        let (file_name, dest, size_bytes) = match dl_result {
            Ok(v) => v,
            Err(err) => {
                if entry.required {
                    if created_new {
                        let _ = state.instances.delete(&instance.id);
                    }
                    return Err(err);
                }
                let warn_line = skip_optional(
                    &err.to_string(),
                    &mut skipped_optional,
                    &mut skipped_set,
                    &mut installed_mods,
                );
                state
                    .process
                    .push_log(
                        ConsoleLogEvent {
                            instance_id: instance.id.clone(),
                            stream: "launcher".into(),
                            level: LogLevel::WARN,
                            line: warn_line,
                            timestamp: Local::now().format("%H:%M:%S").to_string(),
                        },
                        &c_sink,
                    )
                    .await;
                continue;
            }
        };

        installed_mods.push(InstalledMod {
            display_name: file_name.trim_end_matches(".jar").to_string(),
            file_name: file_name.clone(),
            enabled: true,
            size_bytes,
        });

        // Auto-resolve required dependencies recursively (inheriting optional status from parent)
        for (dep_pid, dep_vid) in extract_required_dependencies(&selected) {
            let has_pid = dep_pid.is_some();
            let raw_lookup = dep_pid.clone().or_else(|| dep_vid.clone());
            let Some(lookup_orig) = raw_lookup else {
                continue;
            };
            let lookup = remap_ornithe_dep(&loader_slug, &lookup_orig).to_string();
            let key = lookup.to_lowercase();
            let version_override = if lookup != lookup_orig { None } else { dep_vid };

            if seen_keys.insert(key) {
                total_planned += 1;
                let parent_opt = if entry.required {
                    None
                } else {
                    Some(
                        entry
                            .parent_optional_file
                            .clone()
                            .unwrap_or_else(|| (entry.label.clone(), dest.clone())),
                    )
                };
                queue.push_back(ModQueueEntry {
                    id_or_slug: lookup.clone(),
                    has_project_id: has_pid,
                    version_id: version_override,
                    label: format!("dep:{lookup}"),
                    required: entry.required,
                    parent_optional_file: parent_opt,
                });
            }
        }
    }

    let updated_instance = state.instances.get(&instance.id)?;
    emit_progress(
        &app,
        &pack.id,
        "Ready".into(),
        total_planned,
        total_planned.max(1),
        true,
    );

    Ok(InstallSignaturePackResult {
        instance: updated_instance,
        installed_mods,
        skipped_optional,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn embedded_catalog_parses_all_four_packs() {
        let packs = load_signature_packs().unwrap();
        assert_eq!(packs.len(), 4);
        assert_eq!(packs[0].id, "loser-pvp-1-8-9");
        assert_eq!(packs[0].loader, "ornithe");
        assert_eq!(packs[0].mc_version, "1.8.9");
        assert!(packs[0].mods.iter().any(|m| m.slug == "osl"));
        assert!(packs[0].mods.iter().any(|m| m.slug == "moehreag-legacy-lwjgl3"));
        assert_eq!(packs[1].id, "loser-modern-pvp");
        assert_eq!(packs[2].id, "loser-smp-plus");
        assert_eq!(packs[3].id, "loser-lite");
    }

    #[test]
    fn parses_loader_kinds_including_ornithe() {
        assert_eq!(parse_loader_kind("ornithe").unwrap(), ModLoaderKind::Ornithe);
        assert_eq!(parse_loader_kind("Fabric").unwrap(), ModLoaderKind::Fabric);
        assert_eq!(parse_loader_kind("VANILLA").unwrap(), ModLoaderKind::Vanilla);
        assert!(parse_loader_kind("unknown").is_err());
    }

    #[test]
    fn extracts_only_required_modrinth_dependencies() {
        let version_json = json!({
            "dependencies": [
                { "project_id": "P7dR8mSH", "version_id": null, "dependency_type": "required" },
                { "project_id": "opt123", "version_id": "v1", "dependency_type": "optional" },
                { "project_id": "incomp", "dependency_type": "incompatible" },
                { "project_id": "req2", "version_id": "v2", "dependency_type": "required" }
            ]
        });
        let reqs = extract_required_dependencies(&version_json);
        assert_eq!(reqs.len(), 2);
        assert_eq!(reqs[0], (Some("P7dR8mSH".into()), None));
        assert_eq!(reqs[1], (Some("req2".into()), Some("v2".into())));
    }

    #[test]
    fn remaps_fabric_api_to_osl_on_ornithe() {
        assert_eq!(remap_ornithe_dep("ornithe", "P7dR8mSH"), "EHGtwpJv");
        assert_eq!(remap_ornithe_dep("ornithe", "fabric-api"), "EHGtwpJv");
        assert_eq!(remap_ornithe_dep("fabric", "P7dR8mSH"), "P7dR8mSH");
        assert_eq!(remap_ornithe_dep("ornithe", "argentum"), "argentum");
    }

    #[test]
    fn url_encodes_modrinth_version_query_params() {
        let client = reqwest::Client::new();
        let req = build_modrinth_version_url(&client, "sodium", "1.21.11", "fabric")
            .unwrap()
            .build()
            .unwrap();
        let query = req.url().query().unwrap_or("");
        assert!(query.contains("loaders=%5B%22fabric%22%5D"), "query was: {query}");
        assert!(
            query.contains("game_versions=%5B%221.21.11%22%5D"),
            "query was: {query}"
        );
    }
}
