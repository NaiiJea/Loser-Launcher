use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Arc;

use chrono::Local;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::core::auth::{AccountType, AuthenticatedSession};
use crate::core::downloader::ResolvedLaunchBundle;
use crate::core::events::{
    ConsoleLogEvent, ConsoleSink, LaunchState, LaunchStateKind, LogLevel, StateSink,
};
use crate::core::instances::Instance;
use crate::error::{LauncherError, LauncherResult};

pub fn classpath_separator() -> &'static str {
    if cfg!(target_os = "windows") {
        ";"
    } else {
        ":"
    }
}

pub struct LaunchCommandParts {
    pub args: Vec<String>,
    pub working_dir: String,
}

fn substitute_vars(template: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        let token = format!("${{{k}}}");
        out = out.replace(&token, v);
    }
    out
}

/// Redact sensitive secrets (e.g. Minecraft/Microsoft access tokens) and any
/// echoed `--accessToken <val>` / `--accessToken=<val>` flags from log lines before storing or streaming them.
pub fn redact_secrets(line: &str, secrets: &[String]) -> String {
    let mut out = line.to_string();
    for secret in secrets {
        if secret.len() >= 6 && secret != "0" && out.contains(secret.as_str()) {
            out = out.replace(secret.as_str(), "[REDACTED]");
        }
    }

    // Defensively scrub all "--accessToken <value>" and "--accessToken=<value>" occurrences.
    let mut search_from = 0usize;
    while let Some(rel_idx) = out[search_from..].find("--accessToken") {
        let idx = search_from + rel_idx;
        let after_flag = idx + "--accessToken".len();
        let rest = &out[after_flag..];
        let val_start = if rest.starts_with('=') {
            after_flag + 1
        } else {
            let ws_len = rest.len() - rest.trim_start().len();
            if ws_len == 0 {
                search_from = after_flag;
                continue;
            }
            after_flag + ws_len
        };
        let val_rest = &out[val_start..];
        let val_len = val_rest
            .find(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | '"' | '\'' | ')'))
            .unwrap_or(val_rest.len());
        if val_len > 0 && &out[val_start..val_start + val_len] != "[REDACTED]" {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start + val_len;
        }
    }

    out
}

/// Split custom JVM arguments with support for single/double quotes (e.g. `-javaagent:"C:\My Dir\agent.jar"`).
pub fn split_jvm_args(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut in_token = false;

    for ch in raw.chars() {
        match quote {
            Some(q) if ch == q => {
                quote = None;
            }
            Some(_) => {
                current.push(ch);
            }
            None => match ch {
                '"' | '\'' => {
                    quote = Some(ch);
                    in_token = true;
                }
                c if c.is_whitespace() => {
                    if in_token {
                        args.push(std::mem::take(&mut current));
                        in_token = false;
                    }
                }
                _ => {
                    current.push(ch);
                    in_token = true;
                }
            },
        }
    }
    if in_token {
        args.push(current);
    }
    args
}

/// Returns true for Minecraft 1.20+ (and 26.x+) which support `--quickPlayMultiplayer`.
pub fn is_quick_play_version(mc_version: &str) -> bool {
    let mut parts = mc_version.split('.');
    let major: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    if major >= 2 {
        return true;
    }
    major == 1 && minor >= 20
}

/// Parse `host[:port]` (including bracketed IPv6 like `[::1]:25565`) into `(host, port)`,
/// defaulting port to `25565`. Returns `None` for empty, malformed, or unsafe inputs.
pub fn parse_server_host_port(addr: &str) -> Option<(String, u16)> {
    let trimmed = addr.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('-')
        || trimmed.contains("://")
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '/' | '\\' | '"' | '\''))
    {
        return None;
    }

    let (host, port) = if trimmed.starts_with('[') {
        let close = trimmed.find(']')?;
        let host_part = &trimmed[..=close];
        let inner = &trimmed[1..close];
        if inner.is_empty() {
            return None;
        }
        let remainder = &trimmed[close + 1..];
        if remainder.is_empty() {
            (host_part, 25565)
        } else {
            let port_str = remainder.strip_prefix(':')?;
            let p = port_str.parse::<u16>().ok()?;
            if p == 0 {
                return None;
            }
            (host_part, p)
        }
    } else if let Some((host_part, port_str)) = trimmed.rsplit_once(':') {
        if host_part.is_empty() || host_part.contains(':') {
            return None;
        }
        let p = port_str.parse::<u16>().ok()?;
        if p == 0 {
            return None;
        }
        (host_part, p)
    } else {
        (trimmed, 25565)
    };

    if host.is_empty()
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '[' | ']' | ':'))
    {
        return None;
    }

    Some((host.to_string(), port))
}

/// Pure testable function that builds the full JVM + Minecraft command-line argument vector
/// for both legacy (1.8.9) and modern (1.13–2026) version manifests, with optional server quick-join.
pub fn build_command_args(
    instance: &Instance,
    bundle: &ResolvedLaunchBundle,
    session: &AuthenticatedSession,
    cp_separator: &str,
    quick_join_server: Option<&str>,
) -> LaunchCommandParts {
    let cp_joined = bundle
        .classpath
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(cp_separator);
    let natives_str = bundle.natives_dir.to_string_lossy().to_string();
    let assets_str = bundle.assets_dir.to_string_lossy().to_string();
    let user_type = match session.account_type {
        AccountType::Microsoft => "msa",
        AccountType::Offline => "legacy",
    };

    let mut vars = HashMap::new();
    vars.insert("auth_player_name", session.username.clone());
    vars.insert("version_name", bundle.version_id.clone());
    vars.insert("game_directory", instance.game_dir.clone());
    vars.insert("assets_root", assets_str.clone());
    vars.insert("game_assets", assets_str);
    vars.insert("assets_index_name", bundle.asset_index_id.clone());
    vars.insert("auth_uuid", session.uuid.clone());
    vars.insert("auth_access_token", session.access_token.clone());
    vars.insert(
        "auth_session",
        format!("token:{}:{}", session.access_token, session.uuid),
    );
    vars.insert("user_type", user_type.to_string());
    vars.insert("user_properties", "{}".to_string());
    vars.insert("version_type", "release".to_string());
    vars.insert("natives_directory", natives_str.clone());
    vars.insert("launcher_name", "LoserLauncher".to_string());
    vars.insert("launcher_version", "0.1.0".to_string());
    vars.insert("classpath", cp_joined.clone());
    vars.insert("classpath_separator", cp_separator.to_string());
    vars.insert("clientid", "0".to_string());
    vars.insert("auth_xuid", session.xuid.clone());

    let mut args: Vec<String> = Vec::new();

    // 1. Memory allocation
    args.push(format!("-Xms{}M", instance.ram_min_mb));
    args.push(format!("-Xmx{}M", instance.ram_max_mb));

    // 2. User custom JVM args (quote-aware for paths with spaces)
    if !instance.jvm_args.trim().is_empty() {
        args.extend(split_jvm_args(&instance.jvm_args));
    }

    // 3. Modern JVM args or legacy natives + classpath
    if !bundle.modern_jvm_args.is_empty() {
        for raw in &bundle.modern_jvm_args {
            args.push(substitute_vars(raw, &vars));
        }
        // Ensure classpath is present if loader patch didn't include it
        if !args.iter().any(|a| a == "-cp" || a == "-classpath") {
            args.push("-cp".to_string());
            args.push(cp_joined);
        }
        if !args.iter().any(|a| a.starts_with("-Djava.library.path=")) {
            args.push(format!("-Djava.library.path={natives_str}"));
        }
    } else {
        args.push(format!("-Djava.library.path={natives_str}"));
        args.push("-Dminecraft.launcher.brand=LoserLauncher".to_string());
        args.push("-Dminecraft.launcher.version=0.1.0".to_string());
        args.push("-cp".to_string());
        args.push(cp_joined);
    }

    // 4. Main class
    args.push(bundle.main_class.clone());

    // 5. Game arguments (legacy string vs modern list)
    if let Some(legacy_str) = &bundle.legacy_minecraft_args {
        for token in legacy_str.split_whitespace() {
            args.push(substitute_vars(token, &vars));
        }
    } else {
        for raw in &bundle.modern_game_args {
            args.push(substitute_vars(raw, &vars));
        }
    }

    // Optional window dimensions
    if let (Some(w), Some(h)) = (instance.width, instance.height) {
        if w > 0 && h > 0 && !args.iter().any(|a| a == "--width") {
            args.push("--width".to_string());
            args.push(w.to_string());
            args.push("--height".to_string());
            args.push(h.to_string());
        }
    }

    // 6. Optional 1-click Server Quick-Join (strictly validated)
    if let Some((host, port)) = quick_join_server.and_then(parse_server_host_port) {
        if is_quick_play_version(&bundle.version_id) {
            args.push("--quickPlayMultiplayer".to_string());
            args.push(format!("{host}:{port}"));
        } else {
            args.push("--server".to_string());
            args.push(host);
            args.push("--port".to_string());
            args.push(port.to_string());
        }
    }

    LaunchCommandParts {
        args,
        working_dir: instance.game_dir.clone(),
    }
}

fn infer_log_level(line: &str, stream: &str) -> LogLevel {
    if stream == "stderr" {
        return LogLevel::ERROR;
    }
    let upper = line.to_uppercase();
    if upper.contains("/ERROR]") || upper.contains("[ERROR]") || upper.contains("EXCEPTION") {
        LogLevel::ERROR
    } else if upper.contains("/WARN]") || upper.contains("[WARN]") {
        LogLevel::WARN
    } else if upper.contains("/DEBUG]") || upper.contains("[DEBUG]") {
        LogLevel::DEBUG
    } else {
        LogLevel::INFO
    }
}

fn now_ts() -> String {
    Local::now().format("%H:%M:%S").to_string()
}

pub struct ProcessManager {
    state: Arc<Mutex<LaunchState>>,
    console_history: Arc<Mutex<Vec<ConsoleLogEvent>>>,
    child: Arc<Mutex<Option<Child>>>,
    launching: Arc<std::sync::atomic::AtomicBool>,
}

impl Default for ProcessManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ProcessManager {
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(LaunchState::default())),
            console_history: Arc::new(Mutex::new(Vec::new())),
            child: Arc::new(Mutex::new(None)),
            launching: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        }
    }

    /// Atomically reserve a launch slot so rapid double-clicks during download cannot race.
    pub async fn try_begin_launch(&self) -> LauncherResult<()> {
        if self.child.lock().await.is_some() {
            return Err(LauncherError::Process(
                "A Minecraft process is already running".into(),
            ));
        }
        if self
            .launching
            .compare_exchange(
                false,
                true,
                std::sync::atomic::Ordering::SeqCst,
                std::sync::atomic::Ordering::SeqCst,
            )
            .is_err()
        {
            return Err(LauncherError::Process("A launch is already in progress".into()));
        }
        Ok(())
    }

    pub fn finish_launch_setup(&self) {
        self.launching
            .store(false, std::sync::atomic::Ordering::SeqCst);
    }

    pub async fn get_state(&self) -> LaunchState {
        self.state.lock().await.clone()
    }

    pub async fn get_history(&self) -> Vec<ConsoleLogEvent> {
        self.console_history.lock().await.clone()
    }

    pub async fn clear_history(&self) {
        self.console_history.lock().await.clear();
    }

    pub async fn set_state(&self, next: LaunchState, state_sink: &StateSink) {
        *self.state.lock().await = next.clone();
        state_sink(next);
    }

    pub async fn push_log(&self, event: ConsoleLogEvent, console_sink: &ConsoleSink) {
        {
            let mut hist = self.console_history.lock().await;
            hist.push(event.clone());
            if hist.len() > 2000 {
                let overflow = hist.len() - 2000;
                hist.drain(0..overflow);
            }
        }
        console_sink(event);
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn spawn_game(
        &self,
        java_path: &str,
        instance: &Instance,
        bundle: &ResolvedLaunchBundle,
        session: &AuthenticatedSession,
        quick_join_server: Option<&str>,
        console_sink: ConsoleSink,
        state_sink: StateSink,
        on_exit: Arc<dyn Fn() + Send + Sync>,
    ) -> LauncherResult<()> {
        if self.child.lock().await.is_some() {
            return Err(LauncherError::Process(
                "A Minecraft process is already running".into(),
            ));
        }

        let cmd_parts = build_command_args(
            instance,
            bundle,
            session,
            classpath_separator(),
            quick_join_server,
        );

        // Secrets to automatically redact from ALL streamed stdout/stderr/launcher logs.
        let mut secret_list = Vec::new();
        if !session.access_token.is_empty() && session.access_token != "0" {
            secret_list.push(session.access_token.clone());
        }
        let secrets = Arc::new(secret_list);

        let mut cmd = Command::new(java_path);
        cmd.args(&cmd_parts.args)
            .current_dir(&cmd_parts.working_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd.spawn().map_err(|e| {
            LauncherError::Process(format!("Failed to start Java at '{java_path}': {e}"))
        })?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        *self.child.lock().await = Some(child);

        let mode_label = match session.account_type {
            AccountType::Microsoft => "Online (msa)",
            AccountType::Offline => "Offline",
        };

        self.set_state(
            LaunchState {
                state: LaunchStateKind::Running,
                instance_id: Some(instance.id.clone()),
                message: Some(format!("Running {} ({})", instance.name, instance.mc_version)),
                exit_code: None,
            },
            &state_sink,
        )
        .await;

        let launch_line = redact_secrets(
            &format!(
                "[Loser Launcher] Spawned {} as {} [{}] with Java ({java_path})",
                bundle.main_class, session.username, mode_label
            ),
            &secrets,
        );

        self.push_log(
            ConsoleLogEvent {
                instance_id: instance.id.clone(),
                stream: "launcher".into(),
                level: LogLevel::INFO,
                line: launch_line,
                timestamp: now_ts(),
            },
            &console_sink,
        )
        .await;

        // Stream stdout (redacted)
        if let Some(out) = stdout {
            let history = self.console_history.clone();
            let sink = console_sink.clone();
            let inst_id = instance.id.clone();
            let secrets_ref = secrets.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(out).lines();
                while let Ok(Some(raw_line)) = lines.next_line().await {
                    let line = redact_secrets(&raw_line, &secrets_ref);
                    let ev = ConsoleLogEvent {
                        instance_id: inst_id.clone(),
                        stream: "stdout".into(),
                        level: infer_log_level(&line, "stdout"),
                        line,
                        timestamp: now_ts(),
                    };
                    let mut h = history.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        h.remove(0);
                    }
                    drop(h);
                    sink(ev);
                }
            });
        }

        // Stream stderr (redacted)
        if let Some(err) = stderr {
            let history = self.console_history.clone();
            let sink = console_sink.clone();
            let inst_id = instance.id.clone();
            let secrets_ref = secrets.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(err).lines();
                while let Ok(Some(raw_line)) = lines.next_line().await {
                    let line = redact_secrets(&raw_line, &secrets_ref);
                    let ev = ConsoleLogEvent {
                        instance_id: inst_id.clone(),
                        stream: "stderr".into(),
                        level: infer_log_level(&line, "stderr"),
                        line,
                        timestamp: now_ts(),
                    };
                    let mut h = history.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        h.remove(0);
                    }
                    drop(h);
                    sink(ev);
                }
            });
        }

        // Background exit watcher
        let child_arc = self.child.clone();
        let state_arc = self.state.clone();
        let history_arc = self.console_history.clone();
        let inst_id = instance.id.clone();
        let inst_name = instance.name.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                let status_opt = {
                    let mut guard = child_arc.lock().await;
                    match guard.as_mut() {
                        Some(c) => match c.try_wait() {
                            Ok(Some(status)) => {
                                *guard = None;
                                Some(status)
                            }
                            Ok(None) => None,
                            Err(_) => {
                                *guard = None;
                                None
                            }
                        },
                        None => return,
                    }
                };

                if let Some(status) = status_opt {
                    let code = status.code();
                    let crashed = !status.success();
                    let next_state = LaunchState {
                        state: if crashed {
                            LaunchStateKind::Crashed
                        } else {
                            LaunchStateKind::Idle
                        },
                        instance_id: if crashed { Some(inst_id.clone()) } else { None },
                        message: Some(if crashed {
                            format!("{inst_name} crashed (exit code {:?})", code)
                        } else {
                            format!("{inst_name} exited cleanly")
                        }),
                        exit_code: code,
                    };
                    *state_arc.lock().await = next_state.clone();
                    state_sink(next_state);

                    let ev = ConsoleLogEvent {
                        instance_id: inst_id.clone(),
                        stream: "launcher".into(),
                        level: if crashed { LogLevel::ERROR } else { LogLevel::INFO },
                        line: format!("[Loser Launcher] Process exited with code {:?}", code),
                        timestamp: now_ts(),
                    };
                    let mut h = history_arc.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        h.remove(0);
                    }
                    drop(h);
                    console_sink(ev);
                    on_exit();
                    return;
                }
            }
        });

        Ok(())
    }

    pub async fn kill(
        &self,
        console_sink: &ConsoleSink,
        state_sink: &StateSink,
    ) -> LauncherResult<()> {
        let mut guard = self.child.lock().await;
        if let Some(mut child) = guard.take() {
            let _ = child.kill().await;
            drop(guard);
            let next = LaunchState {
                state: LaunchStateKind::Idle,
                instance_id: None,
                message: Some("Process stopped by user".into()),
                exit_code: Some(0),
            };
            self.set_state(next, state_sink).await;
            self.push_log(
                ConsoleLogEvent {
                    instance_id: "launcher".into(),
                    stream: "launcher".into(),
                    level: LogLevel::WARN,
                    line: "[Loser Launcher] Process terminated by user.".into(),
                    timestamp: now_ts(),
                },
                console_sink,
            )
            .await;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use crate::core::loaders::ModLoaderKind;

    fn offline_session() -> AuthenticatedSession {
        AuthenticatedSession {
            username: "LoserDev".into(),
            uuid: "00000000-0000-3000-8000-000000000001".into(),
            access_token: "0".into(),
            xuid: "0".into(),
            account_type: AccountType::Offline,
        }
    }

    fn ms_session() -> AuthenticatedSession {
        AuthenticatedSession {
            username: "NaiiJea".into(),
            uuid: "12345678-1234-4234-8234-123456789abc".into(),
            access_token: "eyJhbGciOiJSUzI1NiJ9.REAL_SECRET_JWT_PAYLOAD.sig".into(),
            xuid: "2535499999999999".into(),
            account_type: AccountType::Microsoft,
        }
    }

    fn sample_instance(mc: &str) -> Instance {
        Instance {
            id: "i1".into(),
            name: "Test".into(),
            mc_version: mc.into(),
            loader: ModLoaderKind::Vanilla,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 4096,
            jvm_args: "-XX:+UseG1GC".into(),
            game_dir: "/games/test".into(),
            width: Some(1280),
            height: Some(720),
            last_played: None,
            created_at: "".into(),
            mod_count: 0,
            signature_pack_id: None,
            total_playtime_secs: 0,
        }
    }

    #[test]
    fn builds_legacy_1_8_9_args_cleanly() {
        let inst = sample_instance("1.8.9");
        let bundle = ResolvedLaunchBundle {
            main_class: "net.minecraft.client.main.Main".into(),
            version_id: "1.8.9".into(),
            asset_index_id: "1.8".into(),
            assets_dir: PathBuf::from("/meta/assets"),
            natives_dir: PathBuf::from("/games/test/natives"),
            classpath: vec![PathBuf::from("/libs/a.jar"), PathBuf::from("/versions/1.8.9.jar")],
            java_major_version: 8,
            legacy_minecraft_args: Some(
                "--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userType ${user_type}"
                    .into(),
            ),
            modern_game_args: vec![],
            modern_jvm_args: vec![],
        };

        let built = build_command_args(&inst, &bundle, &offline_session(), ":", Some("mc.hypixel.net"));
        assert!(built.args.contains(&"-Xms1024M".to_string()));
        assert!(built.args.contains(&"-Xmx4096M".to_string()));
        assert!(built.args.contains(&"-Djava.library.path=/games/test/natives".to_string()));
        assert!(built.args.contains(&"/libs/a.jar:/versions/1.8.9.jar".to_string()));
        assert!(built.args.contains(&"LoserDev".to_string()));
        assert!(built.args.contains(&"legacy".to_string()));
        assert!(built.args.contains(&"--server".to_string()));
        assert!(built.args.contains(&"mc.hypixel.net".to_string()));
        assert!(built.args.contains(&"--port".to_string()));
        assert!(built.args.contains(&"25565".to_string()));
        assert!(!built.args.iter().any(|a| a.contains("${")));
    }

    #[test]
    fn builds_modern_1_21_args_with_msa_session() {
        let inst = sample_instance("1.21.4");
        let session = ms_session();
        let bundle = ResolvedLaunchBundle {
            main_class: "net.fabricmc.loader.impl.launch.knot.KnotClient".into(),
            version_id: "1.21.4".into(),
            asset_index_id: "19".into(),
            assets_dir: PathBuf::from("/meta/assets"),
            natives_dir: PathBuf::from("/games/test/natives"),
            classpath: vec![PathBuf::from("/libs/fabric.jar"), PathBuf::from("/versions/1.21.4.jar")],
            java_major_version: 21,
            legacy_minecraft_args: None,
            modern_game_args: vec![
                "--username".into(),
                "${auth_player_name}".into(),
                "--uuid".into(),
                "${auth_uuid}".into(),
                "--accessToken".into(),
                "${auth_access_token}".into(),
                "--userType".into(),
                "${user_type}".into(),
                "--xuid".into(),
                "${auth_xuid}".into(),
            ],
            modern_jvm_args: vec![
                "-Djava.library.path=${natives_directory}".into(),
                "-cp".into(),
                "${classpath}".into(),
            ],
        };

        let built = build_command_args(&inst, &bundle, &session, ";", Some("mc.hypixel.net"));
        assert!(built.args.contains(&"/libs/fabric.jar;/versions/1.21.4.jar".to_string()));
        assert!(built.args.contains(&"NaiiJea".to_string()));
        assert!(built.args.contains(&"msa".to_string()));
        assert!(built.args.contains(&session.uuid));
        assert!(built.args.contains(&session.access_token));
        assert!(built.args.contains(&session.xuid));
        assert!(built.args.contains(&"--quickPlayMultiplayer".to_string()));
        assert!(built.args.contains(&"mc.hypixel.net:25565".to_string()));
        assert!(!built.args.iter().any(|a| a.contains("${")));
    }

    #[test]
    fn quick_play_version_detection() {
        assert!(!is_quick_play_version("1.8.9"));
        assert!(!is_quick_play_version("1.19.4"));
        assert!(is_quick_play_version("1.20.1"));
        assert!(is_quick_play_version("1.21.11"));
        assert!(is_quick_play_version("26.4.1"));
    }

    #[test]
    fn rejects_invalid_quick_join_inputs_and_parses_ipv6() {
        assert_eq!(parse_server_host_port(""), None);
        assert_eq!(parse_server_host_port("   "), None);
        assert_eq!(parse_server_host_port("--evil"), None);
        assert_eq!(parse_server_host_port("host:notaport"), None);
        assert_eq!(parse_server_host_port(":25565"), None);
        assert_eq!(parse_server_host_port("host:0"), None);
        assert_eq!(parse_server_host_port("bad host"), None);
        assert_eq!(parse_server_host_port("https://mc.hypixel.net"), None);
        assert_eq!(
            parse_server_host_port("play.example.com:25570"),
            Some(("play.example.com".into(), 25570))
        );
        assert_eq!(
            parse_server_host_port("[::1]:25566"),
            Some(("[::1]".into(), 25566))
        );
        assert_eq!(
            parse_server_host_port("[::1]"),
            Some(("[::1]".into(), 25565))
        );
    }

    #[test]
    fn splits_quoted_jvm_args_with_spaces() {
        let parsed = split_jvm_args(r#"-XX:+UseG1GC -javaagent:"C:\Users\First Last\agent.jar" '-Dfoo=bar baz'"#);
        assert_eq!(
            parsed,
            vec![
                "-XX:+UseG1GC",
                r"-javaagent:C:\Users\First Last\agent.jar",
                "-Dfoo=bar baz",
            ]
        );
    }

    #[test]
    fn redacts_tokens_and_access_token_flags() {
        let secret = "eyJhbGciOiJSUzI1NiJ9.REAL_SECRET_JWT_PAYLOAD.sig".to_string();
        let line = format!("Debug dump: token={secret} ok");
        assert_eq!(
            redact_secrets(&line, std::slice::from_ref(&secret)),
            "Debug dump: token=[REDACTED] ok"
        );

        let flag_line = "Args: --username Steve --accessToken super_secret_value --userType msa";
        assert_eq!(
            redact_secrets(flag_line, &[]),
            "Args: --username Steve --accessToken [REDACTED] --userType msa"
        );

        let eq_multi = "first --accessToken=secret_one, second --accessToken secret_two)";
        assert_eq!(
            redact_secrets(eq_multi, &[]),
            "first --accessToken=[REDACTED], second --accessToken [REDACTED])"
        );

        let clean = "[Render thread/INFO]: Setting user: Steve";
        assert_eq!(redact_secrets(clean, &[secret]), clean);
    }
}
