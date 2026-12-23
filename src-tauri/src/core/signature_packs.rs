use std::collections::{HashSet, VecDeque};
use std::path::Path;
use std::sync::Arc;

use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};

use crate::commands::AppState;
use crate::core::downloader::download_file_verified;
use crate::core::events::{ConsoleLogEvent, ConsoleSink, LogLevel};
use crate::core::instances::{
    validate_safe_filename, CreateInstanceRequest, InstalledMod, Instance,
};
use crate::core::loaders::{get_loader, ModLoaderKind};
use crate::core::modrinth::loader_query_candidates;
use crate::core::settings::load_settings;
use crate::error::{LauncherError, LauncherResult};

const SIGNATURE_PACKS_JSON: &str = include_str!("../../resources/signature_packs.json");
const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const FABRIC_API_PROJECT_ID: &str = "P7dR8mSH";
const FABRIC_API_SLUG: &str = "fabric-api";
const USER_AGENT: &str = concat!(
    "LoserLauncher/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/NaiiJea/Loser-Launcher)"
);

#[derive(Debug, Clone, Deserialize)]
struct RawSignatureMod {
    slug: String,
    required: bool,
    #[serde(default, alias = "versionPin")]
    version_pin: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawSignaturePack {
    id: String,
    name: String,
    tag: String,
    mc_version: String,
    loader: String,
    #[serde(default, alias = "javaMajor")]
    java_major: Option<u32>,
    recommended_ram_mb: u32,
    mods: Vec<RawSignatureMod>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignatureModSpec {
    pub slug: String,
    pub required: bool,
    #[serde(default)]
    pub version_pin: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignaturePack {
    pub id: String,
    pub name: String,
    pub tag: String,
    pub mc_version: String,
    pub loader: String,
    #[serde(default)]
    pub java_major: Option<u32>,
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
    /// Optional pinned version_id from a required dependency entry
    version_id: Option<String>,
    /// Optional pinned version_number from signature_packs.json
    version_pin: Option<String>,
    /// Display label for progress UI
    label: String,
    /// Parent mod slug/label if this entry was queued as a transitive dependency
    required_by: Option<String>,
    required: bool,
}

impl ModQueueEntry {
    fn display_context(&self) -> String {
        format_mod_context(&self.label, self.required_by.as_deref())
    }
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
            java_major: p.java_major,
            recommended_ram_mb: p.recommended_ram_mb,
            mods: p
                .mods
                .into_iter()
                .map(|m| SignatureModSpec {
                    slug: m.slug,
                    required: m.required,
                    version_pin: m.version_pin,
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
        other => Err(LauncherError::Unsupported(format!(
            "Unsupported signature pack loader '{other}'"
        ))),
    }
}

/// Returns true when a Modrinth project ID or slug is known to be incompatible
/// with the target loader (e.g. Fabric API on Ornithe 1.8.9).
pub fn is_incompatible_for_loader(id_or_slug: &str, loader_slug: &str) -> bool {
    if !loader_slug.trim().eq_ignore_ascii_case("ornithe") {
        return false;
    }
    let normalized = id_or_slug.trim();
    normalized.eq_ignore_ascii_case(FABRIC_API_PROJECT_ID)
        || normalized.eq_ignore_ascii_case(FABRIC_API_SLUG)
}

/// Formats a mod label with its parent mod context when queued as a transitive dependency.
pub fn format_mod_context(label: &str, required_by: Option<&str>) -> String {
    match required_by {
        Some(parent) => format!("{label} (required by {parent})"),
        None => label.to_string(),
    }
}

/// Returns true when a Modrinth version JSON explicitly declares support for `mc_version`.
pub fn version_supports_game_version(version_json: &Value, mc_version: &str) -> bool {
    let target = mc_version.trim();
    if target.is_empty() {
        return true;
    }
    version_json
        .get("game_versions")
        .and_then(|g| g.as_array())
        .is_some_and(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str())
                .any(|s| s.trim().eq_ignore_ascii_case(target))
        })
}

/// Returns true when a Modrinth version JSON matches a pinned `version_number` or version `id`.
pub fn version_matches_pin(version_json: &Value, pin: &str) -> bool {
    let target = pin.trim();
    if target.is_empty() {
        return true;
    }
    let matches_number = version_json
        .get("version_number")
        .and_then(|v| v.as_str())
        .is_some_and(|s| s.trim().eq_ignore_ascii_case(target));
    let matches_id = version_json
        .get("id")
        .and_then(|v| v.as_str())
        .is_some_and(|s| s.trim().eq_ignore_ascii_case(target));
    matches_number || matches_id
}

/// Selects the first version tagged with the exact requested loader when available,
/// falling back to the first returned version otherwise.
pub fn select_preferred_version(versions: Vec<Value>, loader_slug: &str) -> Option<Value> {
    let target = loader_slug.trim().to_lowercase();
    if !target.is_empty() && target != "vanilla" {
        if let Some(pos) = versions.iter().position(|v| {
            v.get("loaders")
                .and_then(|l| l.as_array())
                .is_some_and(|arr| {
                    arr.iter()
                        .filter_map(|item| item.as_str())
                        .any(|s| s.eq_ignore_ascii_case(&target))
                })
        }) {
            return versions.into_iter().nth(pos);
        }
    }
    versions.into_iter().next()
}

/// Pure helper extracting `(project_id, version_id)` for all Modrinth dependencies
/// with `dependency_type == "required"`.
pub fn extract_required_dependencies(
    version_json: &Value,
) -> Vec<(Option<String>, Option<String>)> {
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

async fn resolve_modrinth_version(
    client: &reqwest::Client,
    entry: &ModQueueEntry,
    mc_version: &str,
    loader_slug: &str,
) -> LauncherResult<Option<Value>> {
    // If a dependency pinned an exact version_id, try fetching it first — but only accept it
    // if its game_versions explicitly includes the target mc_version (prevents leaking
    // incompatible alpha/1.13/1.14 OSL jars into Ornithe 1.8.9).
    if let Some(vid) = entry.version_id.as_deref() {
        let res = client
            .get(format!(
                "{MODRINTH_API_BASE}/version/{}",
                urlencoding::encode(vid)
            ))
            .header("User-Agent", USER_AGENT)
            .send()
            .await?;
        if res.status().is_success() {
            let candidate: Value = res.json::<Value>().await?;
            if version_supports_game_version(&candidate, mc_version)
                && entry
                    .version_pin
                    .as_deref()
                    .is_none_or(|pin| version_matches_pin(&candidate, pin))
            {
                return Ok(Some(candidate));
            }
        }
    }

    let query_url = format!(
        "{MODRINTH_API_BASE}/project/{}/version",
        urlencoding::encode(&entry.id_or_slug)
    );
    let game_versions_param = serde_json::to_string(&vec![mc_version])?;

    for loaders_candidate in loader_query_candidates(loader_slug) {
        let mut req = client
            .get(&query_url)
            .header("User-Agent", USER_AGENT)
            .query(&[("game_versions", game_versions_param.as_str())]);

        let loaders_param = if !loaders_candidate.is_empty() {
            Some(serde_json::to_string(&loaders_candidate)?)
        } else {
            None
        };
        if let Some(ref lp) = loaders_param {
            req = req.query(&[("loaders", lp.as_str())]);
        }

        let res = req.send().await?;
        let status = res.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !status.is_success() {
            return Err(LauncherError::Process(format!(
                "Modrinth API returned HTTP {status} for '{}' ({mc_version} / {loader_slug})",
                entry.display_context()
            )));
        }
        let versions: Vec<Value> = res
            .json::<Value>()
            .await?
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|v| version_supports_game_version(v, mc_version))
            .filter(|v| {
                entry
                    .version_pin
                    .as_deref()
                    .is_none_or(|pin| version_matches_pin(v, pin))
            })
            .collect();
        if let Some(selected) = select_preferred_version(versions, loader_slug) {
            return Ok(Some(selected));
        }
    }

    Ok(None)
}

async fn download_selected_mod(
    client: &reqwest::Client,
    selected: &Value,
    mods_dir: &Path,
    label: &str,
) -> LauncherResult<InstalledMod> {
    let files = selected
        .get("files")
        .and_then(|f| f.as_array())
        .ok_or_else(|| LauncherError::Process(format!("Missing files for '{label}'")))?;
    let primary = files
        .iter()
        .find(|f| f.get("primary").and_then(|p| p.as_bool()).unwrap_or(false))
        .or_else(|| files.first())
        .ok_or_else(|| LauncherError::NotFound(format!("No downloadable file for '{label}'")))?;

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
    let size_bytes = download_file_verified(client, dl_url, &dest, sha1).await?;

    Ok(InstalledMod {
        display_name: file_name.trim_end_matches(".jar").to_string(),
        file_name: file_name.to_string(),
        enabled: true,
        size_bytes,
    })
}

fn emit_progress(
    app: &AppHandle,
    pack_id: &str,
    step: String,
    current: usize,
    total: usize,
    done: bool,
) {
    let pct = if done {
        100
    } else if total == 0 {
        0
    } else {
        ((current as f64 / total as f64) * 100.0)
            .round()
            .clamp(0.0, 99.0) as u8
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

async fn push_pack_warning(
    state: &AppState,
    c_sink: &ConsoleSink,
    instance_id: &str,
    line: String,
) {
    state
        .process
        .push_log(
            ConsoleLogEvent {
                instance_id: instance_id.to_string(),
                stream: "launcher".into(),
                level: LogLevel::WARN,
                line,
                timestamp: Local::now().format("%H:%M:%S").to_string(),
            },
            c_sink,
        )
        .await;
}

async fn skip_optional_mod(
    state: &AppState,
    c_sink: &ConsoleSink,
    instance_id: &str,
    label: &str,
    reason: &str,
    skipped_optional: &mut Vec<String>,
) {
    skipped_optional.push(label.to_string());
    push_pack_warning(
        state,
        c_sink,
        instance_id,
        format!("[Signature Packs] Skipped optional mod '{label}': {reason}"),
    )
    .await;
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

    let loader_impl = get_loader(loader_kind);
    let loader_version = loader_impl
        .list_loader_versions(&state.http, &pack.mc_version)
        .await
        .ok()
        .and_then(|list| {
            list.iter()
                .find(|v| v.stable)
                .or_else(|| list.first())
                .map(|v| v.version.clone())
        });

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
                java_major_override: pack.java_major,
                java_path_override: None,
                quick_connect_server: None,
            })?;
            (inst, true)
        }
    };

    let mods_dir = Path::new(&instance.game_dir).join("mods");
    if let Err(err) = tokio::fs::create_dir_all(&mods_dir).await {
        if created_new {
            let _ = state.instances.delete(&instance.id);
        }
        emit_progress(&app, &pack.id, "Failed".into(), 0, 1, true);
        return Err(err.into());
    }

    let mut queue: VecDeque<ModQueueEntry> = VecDeque::new();
    let mut queued_keys: HashSet<String> = HashSet::new();
    let mut seen_project_ids: HashSet<String> = HashSet::new();

    for m in &pack.mods {
        if m.required || include_optional {
            let key = m.slug.to_lowercase();
            if queued_keys.insert(key) {
                queue.push_back(ModQueueEntry {
                    id_or_slug: m.slug.clone(),
                    version_id: None,
                    version_pin: m.version_pin.clone(),
                    label: m.slug.clone(),
                    required_by: None,
                    required: m.required,
                });
            }
        }
    }

    let mut total_planned = queue.len();
    let mut processed = 0usize;
    let mut installed_mods: Vec<InstalledMod> = Vec::new();
    let mut skipped_optional: Vec<String> = Vec::new();

    let console_app = app.clone();
    let c_sink: ConsoleSink = Arc::new(move |ev: ConsoleLogEvent| {
        let _ = console_app.emit("console-log", ev);
    });

    while let Some(entry) = queue.pop_front() {
        processed += 1;
        let entry_ctx = entry.display_context();

        if is_incompatible_for_loader(&entry.id_or_slug, &loader_slug) {
            push_pack_warning(
                &state,
                &c_sink,
                &instance.id,
                format!(
                    "[Signature Packs] Skipped incompatible mod '{entry_ctx}' for {} ({}): Fabric API is not compatible with Ornithe",
                    pack.mc_version, pack.loader
                ),
            )
            .await;
            continue;
        }

        emit_progress(
            &app,
            &pack.id,
            format!(
                "Downloading {} {}/{}",
                entry.label, processed, total_planned
            ),
            processed,
            total_planned.max(1),
            false,
        );

        let version_opt =
            match resolve_modrinth_version(&state.http, &entry, &pack.mc_version, &loader_slug)
                .await
            {
                Ok(v) => v,
                Err(err) => {
                    if entry.required {
                        if created_new {
                            let _ = state.instances.delete(&instance.id);
                        }
                        emit_progress(
                            &app,
                            &pack.id,
                            "Failed".into(),
                            processed,
                            total_planned.max(1),
                            true,
                        );
                        return Err(err);
                    }
                    skip_optional_mod(
                        &state,
                        &c_sink,
                        &instance.id,
                        &entry_ctx,
                        &err.to_string(),
                        &mut skipped_optional,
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
                emit_progress(
                    &app,
                    &pack.id,
                    "Failed".into(),
                    processed,
                    total_planned.max(1),
                    true,
                );
                return Err(LauncherError::NotFound(format!(
                    "Required mod '{entry_ctx}' has no compatible release for {} ({})",
                    pack.mc_version, pack.loader
                )));
            }
            skip_optional_mod(
                &state,
                &c_sink,
                &instance.id,
                &entry_ctx,
                &format!("no {} build for {}", pack.loader, pack.mc_version),
                &mut skipped_optional,
            )
            .await;
            continue;
        };

        // Guard against dependencies pinned only by version_id that resolve to an incompatible project.
        if selected
            .get("project_id")
            .and_then(|v| v.as_str())
            .is_some_and(|pid| is_incompatible_for_loader(pid, &loader_slug))
        {
            push_pack_warning(
                &state,
                &c_sink,
                &instance.id,
                format!(
                    "[Signature Packs] Skipped incompatible mod '{entry_ctx}' for {} ({}): Fabric API is not compatible with Ornithe",
                    pack.mc_version, pack.loader
                ),
            )
            .await;
            continue;
        }

        // Deduplicate by Modrinth project_id
        if let Some(pid) = selected.get("project_id").and_then(|v| v.as_str()) {
            if !seen_project_ids.insert(pid.to_string()) {
                continue;
            }
        }

        // Download primary JAR (SHA-1 verified). Failures on optional mods skip gracefully.
        let installed =
            match download_selected_mod(&state.http, &selected, &mods_dir, &entry_ctx).await {
                Ok(m) => m,
                Err(err) => {
                    if entry.required {
                        if created_new {
                            let _ = state.instances.delete(&instance.id);
                        }
                        emit_progress(
                            &app,
                            &pack.id,
                            "Failed".into(),
                            processed,
                            total_planned.max(1),
                            true,
                        );
                        return Err(err);
                    }
                    skip_optional_mod(
                        &state,
                        &c_sink,
                        &instance.id,
                        &entry_ctx,
                        &err.to_string(),
                        &mut skipped_optional,
                    )
                    .await;
                    continue;
                }
            };

        installed_mods.push(installed);

        // Auto-resolve required dependencies recursively; transitive deps inherit entry.required
        // so an unavailable dependency of an optional mod never aborts the pack.
        for (dep_pid, dep_vid) in extract_required_dependencies(&selected) {
            if let Some(ref pid) = dep_pid {
                if seen_project_ids.contains(pid) {
                    continue;
                }
            }
            let Some(lookup) = dep_pid.clone().or_else(|| dep_vid.clone()) else {
                continue;
            };
            if is_incompatible_for_loader(&lookup, &loader_slug)
                || dep_pid
                    .as_deref()
                    .is_some_and(|pid| is_incompatible_for_loader(pid, &loader_slug))
            {
                let dep_ctx = format_mod_context(&format!("dep:{lookup}"), Some(&entry.label));
                push_pack_warning(
                    &state,
                    &c_sink,
                    &instance.id,
                    format!(
                        "[Signature Packs] Skipped incompatible dependency '{dep_ctx}' for {} ({}): Fabric API is not compatible with Ornithe",
                        pack.mc_version, pack.loader
                    ),
                )
                .await;
                continue;
            }
            let key = lookup.to_lowercase();
            if queued_keys.insert(key) {
                total_planned += 1;
                queue.push_back(ModQueueEntry {
                    id_or_slug: lookup.clone(),
                    version_id: dep_vid,
                    version_pin: None,
                    label: format!("dep:{lookup}"),
                    required_by: Some(entry.label.clone()),
                    required: entry.required,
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
        assert_eq!(packs[0].java_major, Some(17));
        assert!(packs[0]
            .mods
            .iter()
            .any(|m| m.slug == "moehreag-legacy-lwjgl3" && m.required));
        assert!(packs[0].mods.iter().any(|m| m.slug == "osl" && m.required));
        assert!(packs[0]
            .mods
            .iter()
            .any(|m| m.slug == "argentum" && !m.required));
        assert_eq!(packs[1].id, "loser-modern-pvp");
        assert_eq!(packs[1].java_major, Some(21));
        assert_eq!(packs[2].id, "loser-smp-plus");
        assert_eq!(packs[2].java_major, Some(25));
        assert!(packs[2].mods.iter().any(|m| {
            m.slug == "lithium" && m.version_pin.as_deref() == Some("mc26.4-0.27.1-fabric")
        }));
        assert!(!packs[2].mods.iter().any(|m| m.slug == "e4mc"));
        assert_eq!(packs[3].id, "loser-lite");
        assert_eq!(packs[3].java_major, Some(25));
        assert!(packs[3].mods.iter().any(|m| {
            m.slug == "lithium" && m.version_pin.as_deref() == Some("mc26.4-0.27.1-fabric")
        }));
    }

    #[test]
    fn filters_versions_by_game_version_and_pin() {
        let v_189 = json!({
            "id": "v189",
            "version_number": "1.0.0",
            "game_versions": ["1.8.9"]
        });
        let v_114 = json!({
            "id": "v114",
            "version_number": "1.0.0",
            "game_versions": ["1.14.4"]
        });
        assert!(version_supports_game_version(&v_189, "1.8.9"));
        assert!(!version_supports_game_version(&v_114, "1.8.9"));

        let lith_ok = json!({
            "id": "lith1",
            "version_number": "mc26.4-0.27.1-fabric",
            "game_versions": ["26.4.1"]
        });
        let lith_bad = json!({
            "id": "lith0",
            "version_number": "mc26.4-0.27.0-fabric",
            "game_versions": ["26.4.1"]
        });
        assert!(version_matches_pin(&lith_ok, "mc26.4-0.27.1-fabric"));
        assert!(!version_matches_pin(&lith_bad, "mc26.4-0.27.1-fabric"));
    }

    #[test]
    fn parses_loader_kinds_including_ornithe() {
        assert_eq!(
            parse_loader_kind("ornithe").unwrap(),
            ModLoaderKind::Ornithe
        );
        assert_eq!(parse_loader_kind("Fabric").unwrap(), ModLoaderKind::Fabric);
        assert_eq!(
            parse_loader_kind("VANILLA").unwrap(),
            ModLoaderKind::Vanilla
        );
        assert!(parse_loader_kind("forge").is_err());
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
    fn skips_fabric_api_only_on_ornithe() {
        assert!(is_incompatible_for_loader("P7dR8mSH", "ornithe"));
        assert!(is_incompatible_for_loader("p7dr8msh", "Ornithe"));
        assert!(is_incompatible_for_loader("fabric-api", "ornithe"));
        assert!(!is_incompatible_for_loader("P7dR8mSH", "fabric"));
        assert!(!is_incompatible_for_loader("fabric-api", "fabric"));
        assert!(!is_incompatible_for_loader("axolotlclient", "ornithe"));
    }

    #[test]
    fn prefers_exact_ornithe_version_over_fabric_fallback() {
        let with_ornithe = vec![
            json!({ "id": "fab1", "loaders": ["fabric"] }),
            json!({ "id": "orn1", "loaders": ["ornithe"] }),
        ];
        let picked = select_preferred_version(with_ornithe, "ornithe").unwrap();
        assert_eq!(picked.get("id").and_then(|v| v.as_str()), Some("orn1"));

        let fabric_only = vec![json!({ "id": "fab1", "loaders": ["fabric"] })];
        let fallback = select_preferred_version(fabric_only, "ornithe").unwrap();
        assert_eq!(fallback.get("id").and_then(|v| v.as_str()), Some("fab1"));
    }

    #[test]
    fn formats_dependency_context_with_parent() {
        assert_eq!(
            format_mod_context("dep:P7dR8mSH", Some("axolotlclient")),
            "dep:P7dR8mSH (required by axolotlclient)"
        );
        assert_eq!(format_mod_context("axolotlclient", None), "axolotlclient");
    }
}
