use std::path::Path;
use std::sync::Arc;

use chrono::Local;
use tauri::{AppHandle, Emitter, State};

use crate::core::auth::AccountManager;
use crate::core::downloader::{fetch_minecraft_versions, prepare_instance_files, MinecraftVersionInfo};
use crate::core::events::{
    ConsoleLogEvent, ConsoleSink, DownloadProgressEvent, LaunchState, LaunchStateKind, LogLevel,
    ProgressSink, StateSink,
};
use crate::core::instances::{
    ContentPackItem, CreateInstanceRequest, InstalledMod, Instance, InstanceManager,
    UpdateInstanceRequest,
};
use crate::core::java::{
    detect_java_installations as detect_java_sys, download_adoptium_jre, ensure_java_for_version,
    JavaInstallation,
};
use crate::core::launcher::ProcessManager;
use crate::core::loaders::{get_loader, LoaderVersionInfo, ModLoaderKind};
use crate::core::modrinth::{install_mod_to_instance, search_mods, ModrinthSearchResponse};
use crate::core::paths::AppPaths;
use crate::core::playtime::PlaytimeTracker;
use crate::core::rpc::DiscordRpcManager;
use crate::core::server_status::{fetch_server_status as fetch_status_http, ServerStatus};
use crate::core::settings::{load_settings, save_settings as save_settings_disk, LauncherSettings};
use crate::error::{LauncherError, LauncherResult};

pub struct AppState {
    pub paths: AppPaths,
    pub http: reqwest::Client,
    pub instances: InstanceManager,
    pub accounts: AccountManager,
    pub process: ProcessManager,
    pub rpc: DiscordRpcManager,
    pub playtime: PlaytimeTracker,
}

impl AppState {
    pub fn new() -> LauncherResult<Self> {
        let paths = AppPaths::default_system()?;
        let initial_settings = load_settings(&paths).unwrap_or_default();
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()?;
        let instances = InstanceManager::new(paths.clone());
        let accounts = AccountManager::new(paths.clone());
        let process = ProcessManager::new();
        let rpc = DiscordRpcManager::new(
            initial_settings.discord_rpc_enabled,
            initial_settings.discord_app_id,
        );
        let playtime = PlaytimeTracker::new();
        Ok(Self {
            paths,
            http,
            instances,
            accounts,
            process,
            rpc,
            playtime,
        })
    }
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

fn open_dir_os(dir: &Path) -> LauncherResult<()> {
    if !dir.exists() {
        std::fs::create_dir_all(dir)?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(dir).spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(dir).spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open").arg(dir).spawn()?;
    }
    Ok(())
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
pub fn delete_instance(state: State<'_, AppState>, instance_id: String) -> LauncherResult<()> {
    state.instances.delete(&instance_id)
}

#[tauri::command]
pub fn open_instance_folder(state: State<'_, AppState>, instance_id: String) -> LauncherResult<()> {
    let inst = state.instances.get(&instance_id)?;
    open_dir_os(Path::new(&inst.game_dir))
}

#[tauri::command]
pub fn open_external_url(url: String) -> LauncherResult<()> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://")
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '\'')
    {
        return Err(LauncherError::InvalidInput(
            "Only valid https:// URLs may be opened in the browser.".into(),
        ));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(trimmed)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(trimmed).spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open").arg(trimmed).spawn()?;
    }
    Ok(())
}

#[tauri::command]
pub async fn get_minecraft_versions(
    state: State<'_, AppState>,
) -> LauncherResult<Vec<MinecraftVersionInfo>> {
    fetch_minecraft_versions(&state.http).await
}

#[tauri::command]
pub async fn get_fabric_versions(
    state: State<'_, AppState>,
    mc_version: String,
) -> LauncherResult<Vec<LoaderVersionInfo>> {
    let loader = get_loader(ModLoaderKind::Fabric)?;
    loader.list_loader_versions(&state.http, &mc_version).await
}

#[tauri::command]
pub async fn launch_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    quick_join_server: Option<String>,
) -> LauncherResult<()> {
    state.process.try_begin_launch().await?;

    let inst = match state.instances.get(&instance_id) {
        Ok(i) => i,
        Err(err) => {
            state.process.finish_launch_setup();
            return Err(err);
        }
    };
    let settings = match load_settings(&state.paths) {
        Ok(s) => s,
        Err(err) => {
            state.process.finish_launch_setup();
            return Err(err);
        }
    };

    let p_sink = progress_sink(app.clone());
    let c_sink = console_sink(app.clone());
    let s_sink = state_sink(app.clone());

    state
        .process
        .set_state(
            LaunchState {
                state: LaunchStateKind::Downloading,
                instance_id: Some(inst.id.clone()),
                message: Some(format!("Preparing {}", inst.name)),
                exit_code: None,
            },
            &s_sink,
        )
        .await;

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

    let result: LauncherResult<()> = async {
        let session = state.accounts.resolve_launch_session().await?;

        let bundle = prepare_instance_files(
            &state.http,
            &state.paths,
            &inst,
            settings.max_concurrent_downloads,
            p_sink.clone(),
        )
        .await?;

        let java_bin_path = if let Some(custom) = settings
            .custom_java_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !Path::new(custom).is_file() {
                return Err(LauncherError::Java(format!(
                    "Configured manual Java binary not found: '{custom}'"
                )));
            }
            custom.to_string()
        } else {
            ensure_java_for_version(
                &state.http,
                &state.paths,
                bundle.java_major_version,
                &p_sink,
            )
            .await?
            .path
        };

        state.instances.touch_last_played(&inst.id)?;
        state.playtime.start(&inst.id);
        state
            .rpc
            .set_playing(&inst.name, &inst.mc_version, inst.loader.as_str());

        let playtime_ref = state.playtime.clone();
        let rpc_ref = state.rpc.clone();
        let instances_ref = state.instances.clone();
        let on_exit = Arc::new(move || {
            playtime_ref.finish(&instances_ref);
            rpc_ref.set_idle();
        });

        state
            .process
            .spawn_game(
                &java_bin_path,
                &inst,
                &bundle,
                &session,
                quick_join_server.as_deref(),
                c_sink.clone(),
                s_sink.clone(),
                on_exit,
            )
            .await?;

        Ok(())
    }
    .await;

    state.process.finish_launch_setup();

    if let Err(err) = result {
        state.playtime.finish(&state.instances);
        state.rpc.set_idle();
        state
            .process
            .set_state(
                LaunchState {
                    state: LaunchStateKind::Crashed,
                    instance_id: Some(inst.id.clone()),
                    message: Some(err.to_string()),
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
                    line: format!("[Loser Launcher] Launch failed: {err}"),
                    timestamp: Local::now().format("%H:%M:%S").to_string(),
                },
                &c_sink,
            )
            .await;
        return Err(err);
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
    state.rpc.set_idle();
    Ok(())
}

#[tauri::command]
pub async fn get_launch_state(state: State<'_, AppState>) -> LauncherResult<LaunchState> {
    Ok(state.process.get_state().await)
}

#[tauri::command]
pub async fn get_console_history(state: State<'_, AppState>) -> LauncherResult<Vec<ConsoleLogEvent>> {
    Ok(state.process.get_history().await)
}

#[tauri::command]
pub async fn clear_console_history(state: State<'_, AppState>) -> LauncherResult<()> {
    state.process.clear_history().await;
    Ok(())
}

#[tauri::command]
pub fn detect_java_installations(state: State<'_, AppState>) -> LauncherResult<Vec<JavaInstallation>> {
    Ok(detect_java_sys(&state.paths))
}

#[tauri::command]
pub async fn download_java_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    major_version: u32,
) -> LauncherResult<JavaInstallation> {
    download_adoptium_jre(&state.http, &state.paths, major_version, &progress_sink(app)).await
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
) -> LauncherResult<InstalledMod> {
    let inst = state.instances.get(&instance_id)?;
    install_mod_to_instance(
        &state.http,
        &project_id,
        &inst.mc_version,
        inst.loader.as_str(),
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
    state.instances.toggle_mod(&instance_id, &file_name, enabled)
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
pub fn list_content_packs(
    state: State<'_, AppState>,
    instance_id: String,
    kind: String,
) -> LauncherResult<Vec<ContentPackItem>> {
    state.instances.list_content_packs(&instance_id, &kind)
}

#[tauri::command]
pub async fn import_content_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    kind: String,
    source_path: Option<String>,
) -> LauncherResult<Option<ContentPackItem>> {
    let picked = match source_path {
        Some(p) if !p.trim().is_empty() => Some(p),
        _ => {
            use tauri_plugin_dialog::DialogExt;
            let res = tokio::task::spawn_blocking(move || {
                app.dialog()
                    .file()
                    .add_filter("ZIP Pack", &["zip"])
                    .blocking_pick_file()
            })
            .await
            .map_err(|e| LauncherError::Process(format!("File dialog failed: {e}")))?;
            match res {
                Some(fp) => {
                    let path = fp.into_path().map_err(|e| {
                        LauncherError::InvalidInput(format!("Invalid selected file path: {e}"))
                    })?;
                    Some(path.to_string_lossy().to_string())
                }
                None => None,
            }
        }
    };
    let Some(path_str) = picked else {
        return Ok(None);
    };
    let item = state
        .instances
        .import_content_pack(&instance_id, &kind, Path::new(&path_str))?;
    Ok(Some(item))
}

#[tauri::command]
pub fn delete_content_pack(
    state: State<'_, AppState>,
    instance_id: String,
    kind: String,
    file_name: String,
) -> LauncherResult<()> {
    state
        .instances
        .delete_content_pack(&instance_id, &kind, &file_name)
}

#[tauri::command]
pub fn open_content_folder(
    state: State<'_, AppState>,
    instance_id: String,
    kind: String,
) -> LauncherResult<()> {
    let dir = state.instances.content_pack_dir(&instance_id, &kind)?;
    open_dir_os(&dir)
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
    state
        .rpc
        .configure(saved.discord_rpc_enabled, saved.discord_app_id.clone());
    Ok(saved)
}

#[tauri::command]
pub async fn pick_background_image(app: AppHandle) -> LauncherResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| LauncherError::Process(format!("File dialog failed: {e}")))?;

    match picked {
        Some(fp) => {
            let path = fp.into_path().map_err(|e| {
                LauncherError::InvalidInput(format!("Invalid selected file path: {e}"))
            })?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn fetch_server_status(
    state: State<'_, AppState>,
    ip: String,
) -> LauncherResult<ServerStatus> {
    fetch_status_http(&state.http, &ip).await
}
