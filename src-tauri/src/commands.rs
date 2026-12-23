use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::Local;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

use crate::core::auth::AccountManager;
use crate::core::discord::{
    DiscordRpcManager, DiscordRpcMode, DiscordRpcStatus, DiscordStatusSink,
};
use crate::core::downloader::{
    fetch_minecraft_versions, prepare_instance_files, MinecraftVersionInfo,
};
use crate::core::events::{
    ConsoleLogEvent, ConsoleSink, DownloadProgressEvent, LaunchState, LaunchStateKind, LogLevel,
    ProgressSink, StateSink,
};
use crate::core::instances::{
    CreateInstanceRequest, InstalledMod, Instance, InstanceManager, UpdateInstanceRequest,
};
use crate::core::java::{
    detect_java_installations as detect_java_sys, download_adoptium_jre, ensure_java_for_version,
    validate_java_executable as validate_java_exec, JavaInstallation,
};
use crate::core::launcher::{
    redact_log_text, redact_secrets, validate_launch_inputs, ProcessManager,
};
use crate::core::loaders::{get_loader, LoaderVersionInfo, ModLoaderKind};
use crate::core::modrinth::{install_mod_to_instance, search_mods, ModrinthSearchResponse};
use crate::core::paths::AppPaths;
use crate::core::playtime::PlaytimeTracker;
use crate::core::settings::{load_settings, save_settings as save_settings_disk, LauncherSettings};
use crate::error::{LauncherError, LauncherResult};

pub struct AppState {
    pub paths: AppPaths,
    pub http: reqwest::Client,
    pub instances: InstanceManager,
    pub accounts: AccountManager,
    pub process: ProcessManager,
    pub playtime: PlaytimeTracker,
    pub discord_rpc: DiscordRpcManager,
}

impl AppState {
    pub fn new(app: Option<AppHandle>) -> LauncherResult<Self> {
        let paths = AppPaths::default_system()?;
        let initial_settings = load_settings(&paths).unwrap_or_default();
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .build()?;
        let instances = InstanceManager::new(paths.clone());
        let accounts = AccountManager::new(paths.clone());
        let process = ProcessManager::new();
        let playtime = PlaytimeTracker::new();
        let discord_rpc = DiscordRpcManager::new_with_listener(
            initial_settings.discord_rpc_mode,
            app.map(discord_status_sink),
        );
        Ok(Self {
            paths,
            http,
            instances,
            accounts,
            process,
            playtime,
            discord_rpc,
        })
    }
}

fn discord_status_sink(app: AppHandle) -> DiscordStatusSink {
    Arc::new(move |status: DiscordRpcStatus| {
        let _ = app.emit("discord-rpc-status", status);
    })
}

fn progress_sink(app: AppHandle) -> ProgressSink {
    Arc::new(move |ev: DownloadProgressEvent| {
        let _ = app.emit("download-progress", ev);
    })
}

fn console_sink(app: AppHandle) -> ConsoleSink {
    Arc::new(move |ev: ConsoleLogEvent| {
        let _ = app.emit("console-log", ev);
    })
}

fn state_sink(app: AppHandle) -> StateSink {
    Arc::new(move |ev: LaunchState| {
        let _ = app.emit("launch-state", ev);
    })
}

fn open_dir_os(app: &AppHandle, dir: &Path, allowed_root: &Path) -> LauncherResult<()> {
    if !dir.exists() {
        std::fs::create_dir_all(dir)?;
    }
    if !allowed_root.exists() {
        std::fs::create_dir_all(allowed_root)?;
    }
    let canonical_dir = std::fs::canonicalize(dir)?;
    let canonical_root = std::fs::canonicalize(allowed_root)?;
    if !canonical_dir.starts_with(&canonical_root) {
        return Err(LauncherError::InvalidInput(
            "Directory is outside the allowed instances folder.".into(),
        ));
    }
    app.opener()
        .open_path(canonical_dir.to_string_lossy(), None::<&str>)
        .map_err(|e| LauncherError::Process(format!("Failed to open directory: {e}")))?;
    Ok(())
}

fn validate_external_https_url(url: &str) -> LauncherResult<String> {
    let trimmed = url.trim();
    if trimmed.chars().any(|c| {
        c.is_whitespace()
            || c.is_control()
            || matches!(
                c,
                '"' | '\'' | '&' | '|' | '<' | '>' | '^' | '%' | '\r' | '\n' | '\0'
            )
    }) {
        return Err(LauncherError::InvalidInput(
            "URL contains unsupported characters.".into(),
        ));
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| LauncherError::InvalidInput("Invalid external URL.".into()))?;
    if parsed.scheme() != "https" {
        return Err(LauncherError::InvalidInput(
            "Only https:// URLs may be opened in the browser.".into(),
        ));
    }
    if parsed.host_str().is_none() {
        return Err(LauncherError::InvalidInput(
            "External URL must include a valid host.".into(),
        ));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(LauncherError::InvalidInput(
            "External URL must not contain embedded credentials.".into(),
        ));
    }
    Ok(parsed.to_string())
}

#[tauri::command]
pub fn list_instances(state: State<'_, AppState>) -> LauncherResult<Vec<Instance>> {
    state.instances.list()
}

#[tauri::command]
pub fn create_instance(
    state: State<'_, AppState>,
    req: CreateInstanceRequest,
) -> LauncherResult<Instance> {
    state.instances.create(req)
}

#[tauri::command]
pub fn update_instance(
    state: State<'_, AppState>,
    req: UpdateInstanceRequest,
) -> LauncherResult<Instance> {
    state.instances.update(req)
}

#[tauri::command]
pub async fn delete_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> LauncherResult<()> {
    let current = state.process.get_state().await;
    if matches!(
        current.state,
        LaunchStateKind::Running | LaunchStateKind::Downloading
    ) && current.instance_id.as_deref() == Some(instance_id.as_str())
    {
        return Err(LauncherError::Process(
            "Cannot delete an instance while it is running or downloading.".into(),
        ));
    }
    state.instances.delete(&instance_id)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceDiskUsage {
    pub total_bytes: u64,
    pub cache_bytes: u64,
    pub logs_bytes: u64,
    pub crash_reports_bytes: u64,
    pub cleaned_bytes: u64,
}

const INSTANCE_CACHE_SUBDIRS: &[&str] = &[".cache", "cache", ".mixin.out", ".fabric/remappedJars"];

fn dir_size_recursive(path: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let child = entry.path();
        if file_type.is_dir() {
            total = total.saturating_add(dir_size_recursive(&child));
        } else if file_type.is_file() {
            if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn clear_dir_contents(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut freed = 0u64;
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let child = entry.path();
        if file_type.is_dir() {
            let size = dir_size_recursive(&child);
            if std::fs::remove_dir_all(&child).is_ok() {
                freed = freed.saturating_add(size);
            }
        } else if file_type.is_file() {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            if std::fs::remove_file(&child).is_ok() {
                freed = freed.saturating_add(size);
            }
        }
    }
    freed
}

fn safe_ephemeral_subdir(game_dir: &Path, rel: &str) -> Option<PathBuf> {
    let mut current = game_dir.to_path_buf();
    for component in Path::new(rel).components() {
        let std::path::Component::Normal(part) = component else {
            return None;
        };
        current.push(part);
        let meta = std::fs::symlink_metadata(&current).ok()?;
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return None;
        }
    }
    let canonical_root = std::fs::canonicalize(game_dir).ok()?;
    let canonical_target = std::fs::canonicalize(&current).ok()?;
    if canonical_target.starts_with(&canonical_root) && canonical_target != canonical_root {
        Some(canonical_target)
    } else {
        None
    }
}

fn compute_instance_disk_usage(game_dir: &Path, clean: bool) -> InstanceDiskUsage {
    let mut cleaned_bytes = 0u64;
    if clean {
        for rel in ["logs", "crash-reports"] {
            if let Some(dir) = safe_ephemeral_subdir(game_dir, rel) {
                cleaned_bytes = cleaned_bytes.saturating_add(clear_dir_contents(&dir));
            }
        }
        for rel in INSTANCE_CACHE_SUBDIRS {
            if let Some(dir) = safe_ephemeral_subdir(game_dir, rel) {
                cleaned_bytes = cleaned_bytes.saturating_add(clear_dir_contents(&dir));
            }
        }
    }

    let logs_bytes = safe_ephemeral_subdir(game_dir, "logs")
        .map(|d| dir_size_recursive(&d))
        .unwrap_or(0);
    let crash_reports_bytes = safe_ephemeral_subdir(game_dir, "crash-reports")
        .map(|d| dir_size_recursive(&d))
        .unwrap_or(0);
    let cache_bytes = INSTANCE_CACHE_SUBDIRS.iter().fold(0u64, |acc, rel| {
        let sz = safe_ephemeral_subdir(game_dir, rel)
            .map(|d| dir_size_recursive(&d))
            .unwrap_or(0);
        acc.saturating_add(sz)
    });
    let total_bytes = dir_size_recursive(game_dir);

    InstanceDiskUsage {
        total_bytes,
        cache_bytes,
        logs_bytes,
        crash_reports_bytes,
        cleaned_bytes,
    }
}

#[tauri::command]
pub async fn instance_disk_cleanup(
    state: State<'_, AppState>,
    instance_id: String,
    clean: bool,
) -> LauncherResult<InstanceDiskUsage> {
    if clean {
        let current = state.process.get_state().await;
        if matches!(
            current.state,
            LaunchStateKind::Running | LaunchStateKind::Downloading
        ) && current.instance_id.as_deref() == Some(instance_id.as_str())
        {
            return Err(LauncherError::Process(
                "Cannot clean cache or logs while this instance is running or downloading.".into(),
            ));
        }
    }
    let inst = state.instances.get(&instance_id)?;
    let game_dir = PathBuf::from(&inst.game_dir);
    let allowed_root = state.paths.instances_root();
    if !game_dir.exists() {
        return Ok(InstanceDiskUsage {
            total_bytes: 0,
            cache_bytes: 0,
            logs_bytes: 0,
            crash_reports_bytes: 0,
            cleaned_bytes: 0,
        });
    }
    if !allowed_root.exists() {
        std::fs::create_dir_all(&allowed_root)?;
    }
    let canonical_dir = std::fs::canonicalize(&game_dir)?;
    let canonical_root = std::fs::canonicalize(&allowed_root)?;
    if !canonical_dir.starts_with(&canonical_root) {
        return Err(LauncherError::InvalidInput(
            "Directory is outside the allowed instances folder.".into(),
        ));
    }

    tokio::task::spawn_blocking(move || compute_instance_disk_usage(&canonical_dir, clean))
        .await
        .map_err(|e| LauncherError::Process(format!("Disk usage task failed: {e}")))
}

#[tauri::command]
pub fn open_instance_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
) -> LauncherResult<()> {
    let inst = state.instances.get(&instance_id)?;
    open_dir_os(
        &app,
        Path::new(&inst.game_dir),
        &state.paths.instances_root(),
    )
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> LauncherResult<()> {
    let validated = validate_external_https_url(&url)?;
    app.opener()
        .open_url(validated, None::<&str>)
        .map_err(|e| LauncherError::Process(format!("Failed to open URL: {e}")))?;
    Ok(())
}

#[tauri::command]
pub async fn get_minecraft_versions(
    state: State<'_, AppState>,
) -> LauncherResult<Vec<MinecraftVersionInfo>> {
    fetch_minecraft_versions(&state.http).await
}

#[tauri::command]
pub async fn get_loader_versions(
    state: State<'_, AppState>,
    loader: ModLoaderKind,
    mc_version: String,
) -> LauncherResult<Vec<LoaderVersionInfo>> {
    let loader_impl = get_loader(loader);
    loader_impl
        .list_loader_versions(&state.http, &mc_version)
        .await
}

#[tauri::command]
pub async fn launch_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
) -> LauncherResult<()> {
    let inst = state.instances.get(&instance_id)?;
    let settings = load_settings(&state.paths)?;

    let p_sink = progress_sink(app.clone());
    let c_sink = console_sink(app.clone());
    let s_sink = state_sink(app.clone());

    // Reserve the launch slot atomically before any downloads or spawning begin.
    state
        .process
        .try_begin_launch(inst.id.clone(), format!("Preparing {}", inst.name), &s_sink)
        .await?;
    state.discord_rpc.set_starting(
        inst.name.clone(),
        inst.loader.as_str().to_string(),
        inst.mc_version.clone(),
    );

    state
        .process
        .push_log(
            ConsoleLogEvent {
                instance_id: inst.id.clone(),
                stream: "launcher".into(),
                level: LogLevel::INFO,
                line: format!(
                    "[Loser Launcher] Preparing '{}' (MC {} · {} · {}-{} MB)",
                    inst.name,
                    inst.mc_version,
                    inst.loader.as_str(),
                    inst.ram_min_mb,
                    inst.ram_max_mb
                ),
                timestamp: Local::now().format("%H:%M:%S").to_string(),
            },
            &c_sink,
        )
        .await;

    let mut session_secrets: Vec<String> = Vec::new();
    let result: LauncherResult<()> = async {
        let session = state.accounts.resolve_launch_session().await?;
        if !session.access_token.is_empty() && session.access_token != "0" {
            session_secrets.push(session.access_token.clone());
        }

        let bundle = prepare_instance_files(
            &state.http,
            &state.paths,
            &inst,
            settings.max_concurrent_downloads,
            p_sink.clone(),
        )
        .await?;

        // Priority: per-instance Java path override -> global Java path override -> auto-matched version
        let selected_override = inst
            .java_path_override
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                settings
                    .java_path_override
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
            });

        let (java_path, java_info) = match selected_override {
            Some(custom_path) => {
                let info = validate_java_exec(custom_path)?;
                (info.path.clone(), info)
            }
            None => {
                let target_java_major = inst
                    .java_major_override
                    .unwrap_or(bundle.java_major_version);
                let java =
                    ensure_java_for_version(&state.http, &state.paths, target_java_major, &p_sink)
                        .await?;
                (java.path.clone(), java)
            }
        };

        let java_log_line = redact_secrets(
            &format!(
                "[Loser Launcher] Using Java {} ({} {}) at {}",
                java_info.major_version, java_info.vendor, java_info.version_string, java_path
            ),
            &session_secrets,
        );
        state
            .process
            .push_log(
                ConsoleLogEvent {
                    instance_id: inst.id.clone(),
                    stream: "launcher".into(),
                    level: LogLevel::INFO,
                    line: java_log_line,
                    timestamp: Local::now().format("%H:%M:%S").to_string(),
                },
                &c_sink,
            )
            .await;

        validate_launch_inputs(&java_path, &inst, &bundle, &session)?;

        state.instances.touch_last_played(&inst.id)?;
        state.playtime.start(&inst.id);

        let playtime_ref = state.playtime.clone();
        let instances_ref = state.instances.clone();
        let discord_exit_ref = state.discord_rpc.clone();
        let on_exit = Arc::new(move || {
            playtime_ref.finish(&instances_ref);
            discord_exit_ref.set_in_launcher();
        });

        state
            .process
            .spawn_game(
                &java_path,
                &inst,
                &bundle,
                &session,
                c_sink.clone(),
                s_sink.clone(),
                on_exit,
            )
            .await?;

        let current_state = state.process.get_state().await;
        if current_state.state == LaunchStateKind::Running
            && current_state.instance_id.as_deref() == Some(inst.id.as_str())
        {
            state.discord_rpc.set_in_game(
                inst.name.clone(),
                inst.loader.as_str().to_string(),
                inst.mc_version.clone(),
            );
        }

        Ok(())
    }
    .await;

    if let Err(err) = result {
        state.playtime.finish(&state.instances);
        state.discord_rpc.set_in_launcher();
        let safe_err = redact_secrets(&err.to_string(), &session_secrets);
        state
            .process
            .set_state(
                LaunchState {
                    state: LaunchStateKind::Crashed,
                    instance_id: Some(inst.id.clone()),
                    message: Some(safe_err.clone()),
                    exit_code: None,
                },
                &s_sink,
            )
            .await;
        state
            .process
            .push_log(
                ConsoleLogEvent {
                    instance_id: inst.id,
                    stream: "launcher".into(),
                    level: LogLevel::ERROR,
                    line: format!("[Loser Launcher] Launch failed: {safe_err}"),
                    timestamp: Local::now().format("%H:%M:%S").to_string(),
                },
                &c_sink,
            )
            .await;
        return Err(LauncherError::Process(safe_err));
    }

    Ok(())
}

#[tauri::command]
pub async fn kill_instance(app: AppHandle, state: State<'_, AppState>) -> LauncherResult<()> {
    state
        .process
        .kill(&console_sink(app.clone()), &state_sink(app))
        .await?;
    state.playtime.finish(&state.instances);
    state.discord_rpc.set_in_launcher();
    Ok(())
}

#[tauri::command]
pub async fn get_launch_state(state: State<'_, AppState>) -> LauncherResult<LaunchState> {
    Ok(state.process.get_state().await)
}

#[tauri::command]
pub async fn get_console_history(
    state: State<'_, AppState>,
) -> LauncherResult<Vec<ConsoleLogEvent>> {
    Ok(state.process.get_history().await)
}

#[tauri::command]
pub async fn clear_console_history(state: State<'_, AppState>) -> LauncherResult<()> {
    state.process.clear_history().await;
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportConsoleLogResult {
    pub saved_path: String,
    pub used_fallback: bool,
}

fn sanitize_log_filename(requested: Option<&str>) -> String {
    let fallback = format!(
        "loser-launcher-{}.log",
        Local::now().format("%Y%m%d-%H%M%S")
    );
    let Some(raw) = requested else {
        return fallback;
    };
    let leaf = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = leaf
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(['.', '-']);
    if trimmed.is_empty() {
        return fallback;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.ends_with(".log") || lower.ends_with(".txt") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.log")
    }
}

fn pick_log_export_path(default_file_name: &str) -> Result<Option<PathBuf>, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let script = concat!(
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ",
            "Add-Type -AssemblyName System.Windows.Forms; ",
            "$d = New-Object System.Windows.Forms.SaveFileDialog; ",
            "$d.Title = 'Export Console Log'; ",
            "$d.Filter = 'Log Files (*.log)|*.log|Text Files (*.txt)|*.txt|All Files (*.*)|*.*'; ",
            "$d.DefaultExt = 'log'; ",
            "$d.AddExtension = $true; ",
            "$d.OverwritePrompt = $true; ",
            "$d.FileName = $env:LOSER_EXPORT_FILENAME; ",
            "if ($d.ShowDialog() -eq 'OK') { [Console]::Out.Write($d.FileName) }"
        );
        let output = std::process::Command::new("powershell")
            .env("LOSER_EXPORT_FILENAME", default_file_name)
            .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to open save dialog: {e}"))?;
        if !output.status.success() {
            return Err(format!("Save dialog exited with status {}", output.status));
        }
        let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if path.is_empty() {
            None
        } else {
            Some(PathBuf::from(path))
        })
    }
    #[cfg(target_os = "macos")]
    {
        let script = format!(
            "POSIX path of (choose file name with prompt \"Export Console Log\" default name \"{default_file_name}\")"
        );
        let output = std::process::Command::new("osascript")
            .args([
                "-e",
                "try",
                "-e",
                &script,
                "-e",
                "on error",
                "-e",
                "return \"\"",
                "-e",
                "end try",
            ])
            .output()
            .map_err(|e| format!("Failed to open save dialog: {e}"))?;
        if !output.status.success() {
            return Err(format!("Save dialog exited with status {}", output.status));
        }
        let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if path.is_empty() {
            None
        } else {
            Some(PathBuf::from(path))
        })
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let output = std::process::Command::new("zenity")
            .args([
                "--file-selection",
                "--save",
                "--confirm-overwrite",
                "--title=Export Console Log",
                &format!("--filename={default_file_name}"),
                "--file-filter=Log files (*.log *.txt) | *.log *.txt",
            ])
            .output()
            .or_else(|_| {
                std::process::Command::new("kdialog")
                    .args([
                        "--getsavefilename",
                        default_file_name,
                        "*.log *.txt|Log files",
                    ])
                    .output()
            })
            .map_err(|e| format!("No system save dialog available: {e}"))?;
        // Exit code 1 indicates user cancellation in zenity/kdialog.
        if !output.status.success() {
            return Ok(None);
        }
        let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if path.is_empty() {
            None
        } else {
            Some(PathBuf::from(path))
        })
    }
}

fn write_redacted_log_file(path: &Path, content: &str) -> LauncherResult<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let redacted = redact_log_text(content);
    std::fs::write(path, redacted)?;
    Ok(())
}

#[tauri::command]
pub async fn export_console_logs(
    state: State<'_, AppState>,
    content: String,
    default_file_name: Option<String>,
) -> LauncherResult<Option<ExportConsoleLogResult>> {
    let safe_name = sanitize_log_filename(default_file_name.as_deref());
    let logs_dir = state.paths.logs_dir();

    tokio::task::spawn_blocking(move || match pick_log_export_path(&safe_name) {
        Ok(Some(path)) => {
            write_redacted_log_file(&path, &content)?;
            Ok(Some(ExportConsoleLogResult {
                saved_path: path.to_string_lossy().to_string(),
                used_fallback: false,
            }))
        }
        Ok(None) => Ok(None),
        Err(_) => {
            let fallback_path = logs_dir.join(&safe_name);
            write_redacted_log_file(&fallback_path, &content)?;
            Ok(Some(ExportConsoleLogResult {
                saved_path: fallback_path.to_string_lossy().to_string(),
                used_fallback: true,
            }))
        }
    })
    .await
    .map_err(|e| LauncherError::Process(format!("Log export task failed: {e}")))?
}

#[tauri::command]
pub async fn detect_java_installations(
    state: State<'_, AppState>,
) -> LauncherResult<Vec<JavaInstallation>> {
    let paths = state.paths.clone();
    tokio::task::spawn_blocking(move || detect_java_sys(&paths))
        .await
        .map_err(|e| LauncherError::Java(format!("Java detection task failed: {e}")))
}

#[tauri::command]
pub async fn validate_java_executable(path: String) -> LauncherResult<JavaInstallation> {
    tokio::task::spawn_blocking(move || validate_java_exec(&path))
        .await
        .map_err(|e| LauncherError::Java(format!("Java validation task failed: {e}")))?
}

#[tauri::command]
pub async fn pick_java_executable() -> LauncherResult<Option<String>> {
    tokio::task::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let script = concat!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ",
                "Add-Type -AssemblyName System.Windows.Forms; ",
                "$d = New-Object System.Windows.Forms.OpenFileDialog; ",
                "$d.Title = 'Select Java Executable'; ",
                "$d.Filter = 'Java Executable (java.exe;javaw.exe)|java.exe;javaw.exe|All Files (*.*)|*.*'; ",
                "if ($d.ShowDialog() -eq 'OK') { [Console]::Out.Write($d.FileName) }"
            );
            let output = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| LauncherError::Java(format!("Failed to open file dialog: {e}")))?;
            if !output.status.success() {
                return Ok(None);
            }
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            Ok(if path.is_empty() { None } else { Some(path) })
        }
        #[cfg(target_os = "macos")]
        {
            let output = std::process::Command::new("osascript")
                .args([
                    "-e",
                    "try",
                    "-e",
                    "POSIX path of (choose file with prompt \"Select Java Executable\")",
                    "-e",
                    "on error",
                    "-e",
                    "return \"\"",
                    "-e",
                    "end try",
                ])
                .output()
                .map_err(|e| LauncherError::Java(format!("Failed to open file dialog: {e}")))?;
            if !output.status.success() {
                return Ok(None);
            }
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            Ok(if path.is_empty() { None } else { Some(path) })
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let output = std::process::Command::new("zenity")
                .args(["--file-selection", "--title=Select Java Executable"])
                .output()
                .or_else(|_| {
                    std::process::Command::new("kdialog")
                        .args(["--getopenfilename", ".", "Java Executable (java javaw)|All Files (*)"])
                        .output()
                })
                .map_err(|e| {
                    LauncherError::Java(format!(
                        "No system file dialog available (install zenity or kdialog, or paste the path manually): {e}"
                    ))
                })?;
            if !output.status.success() {
                return Ok(None);
            }
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            Ok(if path.is_empty() { None } else { Some(path) })
        }
    })
    .await
    .map_err(|e| LauncherError::Java(format!("File picker task failed: {e}")))?
}

#[tauri::command]
pub async fn download_java_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    major_version: u32,
) -> LauncherResult<JavaInstallation> {
    download_adoptium_jre(
        &state.http,
        &state.paths,
        major_version,
        &progress_sink(app),
    )
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn search_modrinth_mods(
    state: State<'_, AppState>,
    query: String,
    mc_version: String,
    loader: String,
    category: Option<String>,
    sort: String,
    limit: u64,
    offset: u64,
) -> LauncherResult<ModrinthSearchResponse> {
    search_mods(
        &state.http,
        &query,
        &mc_version,
        &loader,
        category.as_deref(),
        &sort,
        limit,
        offset,
    )
    .await
}

#[tauri::command]
pub async fn install_modrinth_mod(
    state: State<'_, AppState>,
    instance_id: String,
    project_id: String,
    mc_version_override: Option<String>,
    loader_override: Option<String>,
) -> LauncherResult<InstalledMod> {
    let inst = state.instances.get(&instance_id)?;
    let target_mc = mc_version_override
        .as_deref()
        .map(str::trim)
        .unwrap_or(&inst.mc_version);
    let target_loader = loader_override
        .as_deref()
        .map(str::trim)
        .unwrap_or_else(|| inst.loader.as_str());
    install_mod_to_instance(
        &state.http,
        &project_id,
        target_mc,
        target_loader,
        Path::new(&inst.game_dir),
    )
    .await
}

#[tauri::command]
pub fn list_instance_mods(
    state: State<'_, AppState>,
    instance_id: String,
) -> LauncherResult<Vec<InstalledMod>> {
    state.instances.list_mods(&instance_id)
}

#[tauri::command]
pub fn toggle_instance_mod(
    state: State<'_, AppState>,
    instance_id: String,
    file_name: String,
    enabled: bool,
) -> LauncherResult<InstalledMod> {
    state
        .instances
        .toggle_mod(&instance_id, &file_name, enabled)
}

#[tauri::command]
pub fn delete_instance_mod(
    state: State<'_, AppState>,
    instance_id: String,
    file_name: String,
) -> LauncherResult<()> {
    state.instances.delete_mod(&instance_id, &file_name)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> LauncherResult<LauncherSettings> {
    load_settings(&state.paths)
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: LauncherSettings,
) -> LauncherResult<LauncherSettings> {
    let saved = save_settings_disk(&state.paths, &settings)?;
    state.discord_rpc.set_mode(saved.discord_rpc_mode);
    Ok(saved)
}

#[tauri::command]
pub fn get_discord_rpc_status(state: State<'_, AppState>) -> LauncherResult<DiscordRpcStatus> {
    Ok(state.discord_rpc.status())
}

#[tauri::command]
pub fn set_discord_rpc_mode(
    state: State<'_, AppState>,
    mode: DiscordRpcMode,
) -> LauncherResult<DiscordRpcStatus> {
    let mut settings = load_settings(&state.paths)?;
    settings.discord_rpc_mode = mode;
    settings.discord_rpc_enabled = mode.is_enabled();
    let saved = save_settings_disk(&state.paths, &settings)?;
    state.discord_rpc.set_mode(saved.discord_rpc_mode);
    Ok(state.discord_rpc.status())
}

#[tauri::command]
pub fn set_discord_rpc_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> LauncherResult<DiscordRpcStatus> {
    let mode = if enabled {
        DiscordRpcMode::Detailed
    } else {
        DiscordRpcMode::Off
    };
    set_discord_rpc_mode(state, mode)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_external_https_urls() {
        assert!(validate_external_https_url("https://www.microsoft.com/link").is_ok());
        assert!(validate_external_https_url("http://example.com").is_err());
        assert!(validate_external_https_url("file:///etc/passwd").is_err());
        assert!(validate_external_https_url("javascript:alert(1)").is_err());
        assert!(validate_external_https_url("https://").is_err());
        assert!(validate_external_https_url("https://user:pass@example.com").is_err());
        assert!(validate_external_https_url("https://example.com & calc").is_err());
        assert!(validate_external_https_url("https://example.com/\"foo").is_err());
    }

    #[test]
    fn sanitizes_log_export_filenames() {
        assert_eq!(
            sanitize_log_filename(Some("daily-driver.log")),
            "daily-driver.log"
        );
        assert_eq!(
            sanitize_log_filename(Some("crash report.txt")),
            "crash-report.txt"
        );
        assert_eq!(
            sanitize_log_filename(Some("../../secret/my log")),
            "my-log.log"
        );
        assert!(sanitize_log_filename(None).ends_with(".log"));
        assert!(sanitize_log_filename(Some("   ")).ends_with(".log"));
    }

    #[test]
    fn writes_redacted_log_export_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target = dir.path().join("export.log");
        let raw = "[12:00:00] [INFO] Authorization: Bearer secret_abc_123\n[12:00:01] [INFO] Java at C:\\Users\\Kiyuri\\jdk\\bin\\java.exe";
        write_redacted_log_file(&target, raw).expect("write log");
        let saved = std::fs::read_to_string(&target).expect("read log");
        assert!(!saved.contains("secret_abc_123"));
        assert!(!saved.contains("Kiyuri"));
        assert!(saved.contains("Bearer [REDACTED]"));
        assert!(saved.contains(r"C:\Users\[REDACTED]\jdk\bin\java.exe"));
    }

    #[test]
    fn cleans_only_ephemeral_instance_dirs() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path();
        std::fs::create_dir_all(root.join("logs")).unwrap();
        std::fs::create_dir_all(root.join("crash-reports")).unwrap();
        std::fs::create_dir_all(root.join(".cache/sub")).unwrap();
        std::fs::create_dir_all(root.join("config")).unwrap();
        std::fs::create_dir_all(root.join("mods")).unwrap();
        std::fs::create_dir_all(root.join("saves/world")).unwrap();

        std::fs::write(root.join("logs/latest.log"), vec![b'a'; 128]).unwrap();
        std::fs::write(root.join("crash-reports/crash.txt"), vec![b'b'; 64]).unwrap();
        std::fs::write(root.join(".cache/sub/item.bin"), vec![b'c'; 256]).unwrap();
        std::fs::write(root.join("config/options.toml"), b"keep=true").unwrap();
        std::fs::write(root.join("options.txt"), b"fov:90").unwrap();
        std::fs::write(root.join("mods/sodium.jar"), b"mod").unwrap();
        std::fs::write(root.join("saves/world/level.dat"), b"world").unwrap();

        let before = compute_instance_disk_usage(root, false);
        assert_eq!(before.logs_bytes, 128);
        assert_eq!(before.crash_reports_bytes, 64);
        assert_eq!(before.cache_bytes, 256);
        assert_eq!(before.cleaned_bytes, 0);
        assert!(before.total_bytes >= 128 + 64 + 256);

        let after = compute_instance_disk_usage(root, true);
        assert_eq!(after.logs_bytes, 0);
        assert_eq!(after.crash_reports_bytes, 0);
        assert_eq!(after.cache_bytes, 0);
        assert_eq!(after.cleaned_bytes, 128 + 64 + 256);
        assert!(root.join("config/options.toml").exists());
        assert!(root.join("options.txt").exists());
        assert!(root.join("mods/sodium.jar").exists());
        assert!(root.join("saves/world/level.dat").exists());
    }
}
