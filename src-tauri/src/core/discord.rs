use std::io::{Read, Write};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

/// Discord Application ID for Loser Launcher Rich Presence.
pub const DISCORD_APP_ID: &str = "1584299417115295836";

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;

const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);
const SYNC_WAIT_TIMEOUT: Duration = Duration::from_millis(600);
const SHUTDOWN_WAIT_TIMEOUT: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DiscordRpcMode {
    Off,
    Minimal,
    #[default]
    Detailed,
}

impl DiscordRpcMode {
    pub fn is_enabled(self) -> bool {
        !matches!(self, Self::Off)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DiscordPresence {
    InLauncher,
    Starting {
        instance_name: String,
        loader: String,
        mc_version: String,
    },
    InGame {
        instance_name: String,
        loader: String,
        mc_version: String,
        started_at: u64,
    },
}

impl DiscordPresence {
    pub fn in_launcher() -> Self {
        Self::InLauncher
    }

    pub fn starting(instance_name: String, loader: String, mc_version: String) -> Self {
        Self::Starting {
            instance_name,
            loader,
            mc_version,
        }
    }

    pub fn in_game_now(instance_name: String, loader: String, mc_version: String) -> Self {
        Self::InGame {
            instance_name,
            loader,
            mc_version,
            started_at: current_unix_secs(),
        }
    }

    pub fn summary(&self, mode: DiscordRpcMode) -> String {
        if mode == DiscordRpcMode::Off {
            return "Off".to_string();
        }
        match self {
            Self::InLauncher => "In Launcher".to_string(),
            Self::Starting { mc_version, .. } => match mode {
                DiscordRpcMode::Minimal => "Starting Minecraft".to_string(),
                DiscordRpcMode::Detailed => format!("Starting Minecraft {mc_version}"),
                DiscordRpcMode::Off => "Off".to_string(),
            },
            Self::InGame {
                instance_name,
                mc_version,
                ..
            } => match mode {
                DiscordRpcMode::Minimal => format!("In-Game · MC {mc_version}"),
                DiscordRpcMode::Detailed => {
                    format!("In-Game · {instance_name} (MC {mc_version})")
                }
                DiscordRpcMode::Off => "Off".to_string(),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcStatus {
    pub mode: DiscordRpcMode,
    pub enabled: bool,
    pub connected: bool,
    pub presence: String,
    pub last_error: Option<String>,
}

pub type DiscordStatusSink = Arc<dyn Fn(DiscordRpcStatus) + Send + Sync>;

enum RpcCommand {
    SetMode {
        mode: DiscordRpcMode,
        ack: Option<Sender<()>>,
    },
    SetPresence(DiscordPresence),
    Shutdown {
        ack: Option<Sender<()>>,
    },
}

fn current_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn encode_frame(opcode: u32, payload: &str) -> Vec<u8> {
    let bytes = payload.as_bytes();
    let mut frame = Vec::with_capacity(8 + bytes.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    frame.extend_from_slice(bytes);
    frame
}

pub fn decode_frame_header(header: [u8; 8]) -> (u32, usize) {
    let op = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    (op, len)
}

pub fn build_handshake_payload(client_id: &str) -> String {
    json!({
        "v": 1,
        "client_id": client_id,
    })
    .to_string()
}

pub fn build_activity_payload(
    presence: &DiscordPresence,
    mode: DiscordRpcMode,
    pid: u32,
    nonce: &str,
) -> String {
    let activity = match presence {
        DiscordPresence::InLauncher => match mode {
            DiscordRpcMode::Minimal => json!({
                "details": "In Launcher",
            }),
            _ => json!({
                "details": "In Launcher",
                "state": "Browsing profiles",
            }),
        },
        DiscordPresence::Starting {
            instance_name,
            loader,
            mc_version,
        } => match mode {
            DiscordRpcMode::Minimal => json!({
                "details": "Starting Minecraft",
            }),
            _ => {
                let state_text = if loader.trim().is_empty() {
                    format!("Minecraft {mc_version}")
                } else {
                    format!("{loader} · Minecraft {mc_version}")
                };
                json!({
                    "details": format!("Starting {instance_name}"),
                    "state": state_text,
                })
            }
        },
        DiscordPresence::InGame {
            instance_name,
            loader,
            mc_version,
            started_at,
        } => match mode {
            DiscordRpcMode::Minimal => json!({
                "details": "In-Game",
                "state": format!("Minecraft {mc_version}"),
                "timestamps": {
                    "start": started_at,
                },
            }),
            _ => {
                let state_text = if loader.trim().is_empty() {
                    format!("Minecraft {mc_version}")
                } else {
                    format!("{loader} · Minecraft {mc_version}")
                };
                json!({
                    "details": format!("In-Game · {instance_name}"),
                    "state": state_text,
                    "timestamps": {
                        "start": started_at,
                    },
                })
            }
        },
    };

    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": nonce,
    })
    .to_string()
}

fn build_clear_activity_payload(pid: u32, nonce: &str) -> String {
    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": Value::Null,
        },
        "nonce": nonce,
    })
    .to_string()
}

trait IpcTransport: Read + Write {}
impl<T: Read + Write> IpcTransport for T {}

#[cfg(target_os = "windows")]
fn open_discord_ipc() -> Result<Box<dyn IpcTransport>, String> {
    use std::fs::OpenOptions;
    let mut last_err = None;
    for idx in 0..=9 {
        let pipe_path = format!(r"\\.\pipe\discord-ipc-{idx}");
        match OpenOptions::new().read(true).write(true).open(&pipe_path) {
            Ok(file) => return Ok(Box::new(file)),
            Err(err) => last_err = Some(err.to_string()),
        }
    }
    Err(last_err.unwrap_or_else(|| "Discord IPC pipe not found".to_string()))
}

#[cfg(unix)]
fn open_discord_ipc() -> Result<Box<dyn IpcTransport>, String> {
    use std::os::unix::net::UnixStream;
    let mut dirs = Vec::new();
    for key in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                dirs.push(trimmed.trim_end_matches('/').to_string());
            }
        }
    }
    if !dirs.iter().any(|d| d == "/tmp") {
        dirs.push("/tmp".to_string());
    }

    let mut last_err = None;
    for dir in dirs {
        for idx in 0..=9 {
            let socket_path = format!("{dir}/discord-ipc-{idx}");
            match UnixStream::connect(&socket_path) {
                Ok(stream) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
                    return Ok(Box::new(stream));
                }
                Err(err) => last_err = Some(err.to_string()),
            }
        }
    }
    Err(last_err.unwrap_or_else(|| "Discord IPC socket not found".to_string()))
}

struct DiscordIpcConnection {
    stream: Box<dyn IpcTransport>,
}

impl DiscordIpcConnection {
    fn connect() -> Result<Self, String> {
        let mut stream = open_discord_ipc()?;
        let handshake = encode_frame(OP_HANDSHAKE, &build_handshake_payload(DISCORD_APP_ID));
        stream
            .write_all(&handshake)
            .map_err(|e| format!("Failed to send Discord handshake: {e}"))?;
        let _ = stream.flush();

        // Read handshake response frame so Discord accepts subsequent SET_ACTIVITY frames.
        let mut conn = Self { stream };
        let (op, body) = conn.read_frame()?;
        if op == OP_CLOSE {
            return Err(format!("Discord closed IPC during handshake: {body}"));
        }
        Ok(conn)
    }

    fn read_frame(&mut self) -> Result<(u32, String), String> {
        let mut header = [0u8; 8];
        self.stream
            .read_exact(&mut header)
            .map_err(|e| format!("Failed to read Discord IPC header: {e}"))?;
        let (op, len) = decode_frame_header(header);
        if len > 1024 * 1024 {
            return Err(format!("Discord IPC payload too large: {len} bytes"));
        }
        let mut buf = vec![0u8; len];
        if len > 0 {
            self.stream
                .read_exact(&mut buf)
                .map_err(|e| format!("Failed to read Discord IPC payload: {e}"))?;
        }
        Ok((op, String::from_utf8_lossy(&buf).to_string()))
    }

    fn send_activity(
        &mut self,
        presence: &DiscordPresence,
        mode: DiscordRpcMode,
    ) -> Result<(), String> {
        let pid = std::process::id();
        let nonce = Uuid::new_v4().to_string();
        let payload = build_activity_payload(presence, mode, pid, &nonce);
        let frame = encode_frame(OP_FRAME, &payload);
        self.stream
            .write_all(&frame)
            .map_err(|e| format!("Failed to send Discord activity: {e}"))?;
        let _ = self.stream.flush();
        let (op, body) = self.read_frame()?;
        if op == OP_CLOSE {
            return Err(format!("Discord closed IPC connection: {body}"));
        }
        Ok(())
    }

    fn clear_and_close(mut self) {
        let pid = std::process::id();
        let nonce = Uuid::new_v4().to_string();
        let clear = encode_frame(OP_FRAME, &build_clear_activity_payload(pid, &nonce));
        let _ = self.stream.write_all(&clear);
        let _ = self.stream.flush();

        let close = encode_frame(OP_CLOSE, "{}");
        let _ = self.stream.write_all(&close);
        let _ = self.stream.flush();
    }
}

type IpcConnector = Box<dyn Fn() -> Result<DiscordIpcConnection, String> + Send + 'static>;

#[derive(Clone)]
pub struct DiscordRpcManager {
    tx: Sender<RpcCommand>,
    status: Arc<Mutex<DiscordRpcStatus>>,
    listener: Option<DiscordStatusSink>,
}

impl DiscordRpcManager {
    pub fn new(initial_mode: DiscordRpcMode) -> Self {
        Self::new_with_listener(initial_mode, None)
    }

    pub fn new_with_listener(
        initial_mode: DiscordRpcMode,
        listener: Option<DiscordStatusSink>,
    ) -> Self {
        Self::new_with_connector(
            initial_mode,
            listener,
            Box::new(DiscordIpcConnection::connect),
        )
    }

    fn new_with_connector(
        initial_mode: DiscordRpcMode,
        listener: Option<DiscordStatusSink>,
        connector: IpcConnector,
    ) -> Self {
        let initial_presence = DiscordPresence::in_launcher();
        let status = Arc::new(Mutex::new(DiscordRpcStatus {
            mode: initial_mode,
            enabled: initial_mode.is_enabled(),
            connected: false,
            presence: initial_presence.summary(initial_mode),
            last_error: None,
        }));

        let (tx, rx) = mpsc::channel::<RpcCommand>();
        let status_ref = status.clone();
        let thread_listener = listener.clone();

        let _ = std::thread::Builder::new()
            .name("discord-rpc".to_string())
            .spawn(move || {
                let mut mode = initial_mode;
                let mut presence = initial_presence;
                let mut conn: Option<DiscordIpcConnection> = None;
                let mut last_attempt: Option<Instant> = None;

                let sync_status = |mode: DiscordRpcMode,
                                   connected: bool,
                                   presence: &DiscordPresence,
                                   last_error: Option<String>| {
                    let next_status = DiscordRpcStatus {
                        mode,
                        enabled: mode.is_enabled(),
                        connected,
                        presence: presence.summary(mode),
                        last_error,
                    };

                    let changed = if let Ok(mut guard) = status_ref.lock() {
                        if *guard != next_status {
                            *guard = next_status.clone();
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };

                    if changed {
                        if let Some(sink) = thread_listener.as_ref() {
                            sink(next_status);
                        }
                    }
                };

                let try_connect_and_send =
                    |conn: &mut Option<DiscordIpcConnection>,
                     last_attempt: &mut Option<Instant>,
                     presence: &DiscordPresence,
                     mode: DiscordRpcMode| {
                        if conn.is_none() {
                            *last_attempt = Some(Instant::now());
                            match connector() {
                                Ok(c) => {
                                    *conn = Some(c);
                                }
                                Err(err) => {
                                    sync_status(mode, false, presence, Some(err));
                                    return;
                                }
                            }
                        }

                        if let Some(c) = conn.as_mut() {
                            match c.send_activity(presence, mode) {
                                Ok(()) => {
                                    sync_status(mode, true, presence, None);
                                }
                                Err(err) => {
                                    *conn = None;
                                    sync_status(mode, false, presence, Some(err));
                                }
                            }
                        }
                    };

                if mode.is_enabled() {
                    try_connect_and_send(&mut conn, &mut last_attempt, &presence, mode);
                }

                loop {
                    let msg = if mode.is_enabled() && conn.is_none() {
                        let wait = match last_attempt {
                            Some(ts) => RECONNECT_INTERVAL.saturating_sub(ts.elapsed()),
                            None => Duration::ZERO,
                        };
                        match rx.recv_timeout(wait) {
                            Ok(cmd) => Some(cmd),
                            Err(RecvTimeoutError::Timeout) => None,
                            Err(RecvTimeoutError::Disconnected) => break,
                        }
                    } else {
                        match rx.recv() {
                            Ok(cmd) => Some(cmd),
                            Err(_) => break,
                        }
                    };

                    match msg {
                        Some(RpcCommand::SetMode {
                            mode: next_mode,
                            ack,
                        }) => {
                            if mode != next_mode {
                                let was_enabled = mode.is_enabled();
                                mode = next_mode;
                                if mode.is_enabled() {
                                    if !was_enabled {
                                        last_attempt = None;
                                    }
                                    try_connect_and_send(
                                        &mut conn,
                                        &mut last_attempt,
                                        &presence,
                                        mode,
                                    );
                                } else {
                                    if let Some(c) = conn.take() {
                                        c.clear_and_close();
                                    }
                                    sync_status(mode, false, &presence, None);
                                }
                            }
                            if let Some(ack_tx) = ack {
                                let _ = ack_tx.send(());
                            }
                        }
                        Some(RpcCommand::SetPresence(next_presence)) => {
                            presence = next_presence;
                            if mode.is_enabled() {
                                try_connect_and_send(&mut conn, &mut last_attempt, &presence, mode);
                            } else {
                                sync_status(mode, false, &presence, None);
                            }
                        }
                        Some(RpcCommand::Shutdown { ack }) => {
                            if let Some(c) = conn.take() {
                                c.clear_and_close();
                            }
                            sync_status(mode, false, &presence, None);
                            if let Some(ack_tx) = ack {
                                let _ = ack_tx.send(());
                            }
                            break;
                        }
                        None => {
                            if mode.is_enabled() && conn.is_none() {
                                try_connect_and_send(&mut conn, &mut last_attempt, &presence, mode);
                            }
                        }
                    }
                }
            });

        Self {
            tx,
            status,
            listener,
        }
    }

    pub fn set_mode(&self, mode: DiscordRpcMode) {
        let (ack_tx, ack_rx) = mpsc::channel();
        let synced = self
            .tx
            .send(RpcCommand::SetMode {
                mode,
                ack: Some(ack_tx),
            })
            .is_ok()
            && ack_rx.recv_timeout(SYNC_WAIT_TIMEOUT).is_ok();

        if !synced {
            let updated = if let Ok(mut guard) = self.status.lock() {
                let prev = guard.clone();
                guard.mode = mode;
                guard.enabled = mode.is_enabled();
                if !mode.is_enabled() {
                    guard.connected = false;
                    guard.presence = "Off".to_string();
                    guard.last_error = None;
                } else if guard.presence == "Off" {
                    guard.presence = DiscordPresence::in_launcher().summary(mode);
                    guard.last_error = None;
                }
                if *guard != prev {
                    Some(guard.clone())
                } else {
                    None
                }
            } else {
                None
            };
            if let Some(next_status) = updated {
                if let Some(sink) = self.listener.as_ref() {
                    sink(next_status);
                }
            }
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.set_mode(if enabled {
            DiscordRpcMode::Detailed
        } else {
            DiscordRpcMode::Off
        });
    }

    pub fn set_in_launcher(&self) {
        let _ = self
            .tx
            .send(RpcCommand::SetPresence(DiscordPresence::in_launcher()));
    }

    pub fn set_starting(&self, instance_name: String, loader: String, mc_version: String) {
        let _ = self
            .tx
            .send(RpcCommand::SetPresence(DiscordPresence::starting(
                instance_name,
                loader,
                mc_version,
            )));
    }

    pub fn set_in_game(&self, instance_name: String, loader: String, mc_version: String) {
        let _ = self
            .tx
            .send(RpcCommand::SetPresence(DiscordPresence::in_game_now(
                instance_name,
                loader,
                mc_version,
            )));
    }

    pub fn shutdown(&self) {
        let (ack_tx, ack_rx) = mpsc::channel();
        if self
            .tx
            .send(RpcCommand::Shutdown { ack: Some(ack_tx) })
            .is_ok()
        {
            let _ = ack_rx.recv_timeout(SHUTDOWN_WAIT_TIMEOUT);
        }
    }

    pub fn status(&self) -> DiscordRpcStatus {
        self.status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| DiscordRpcStatus {
                mode: DiscordRpcMode::Off,
                enabled: false,
                connected: false,
                presence: "Off".to_string(),
                last_error: Some("Discord RPC status lock poisoned".to_string()),
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_and_decodes_ipc_frames() {
        let payload = build_handshake_payload(DISCORD_APP_ID);
        let frame = encode_frame(OP_HANDSHAKE, &payload);
        assert_eq!(frame.len(), 8 + payload.len());
        let header: [u8; 8] = frame[..8].try_into().unwrap();
        let (op, len) = decode_frame_header(header);
        assert_eq!(op, OP_HANDSHAKE);
        assert_eq!(len, payload.len());
        let body = std::str::from_utf8(&frame[8..]).unwrap();
        let parsed: Value = serde_json::from_str(body).unwrap();
        assert_eq!(parsed["v"], 1);
        assert_eq!(parsed["client_id"], "1584299417115295836");
    }

    #[test]
    fn builds_presence_payloads_with_timestamps_only_in_game() {
        let launcher = DiscordPresence::InLauncher;
        let launcher_detailed: Value = serde_json::from_str(&build_activity_payload(
            &launcher,
            DiscordRpcMode::Detailed,
            42,
            "n1",
        ))
        .unwrap();
        assert_eq!(
            launcher_detailed["args"]["activity"]["details"],
            "In Launcher"
        );
        assert_eq!(
            launcher_detailed["args"]["activity"]["state"],
            "Browsing profiles"
        );
        assert!(launcher_detailed["args"]["activity"]
            .get("timestamps")
            .is_none());

        let launcher_minimal: Value = serde_json::from_str(&build_activity_payload(
            &launcher,
            DiscordRpcMode::Minimal,
            42,
            "n2",
        ))
        .unwrap();
        assert_eq!(
            launcher_minimal["args"]["activity"]["details"],
            "In Launcher"
        );
        assert!(launcher_minimal["args"]["activity"].get("state").is_none());
        assert!(launcher_minimal["args"]["activity"]
            .get("timestamps")
            .is_none());

        let starting = DiscordPresence::Starting {
            instance_name: "Daily Driver".into(),
            loader: "Fabric".into(),
            mc_version: "1.21.4".into(),
        };
        let starting_detailed: Value = serde_json::from_str(&build_activity_payload(
            &starting,
            DiscordRpcMode::Detailed,
            42,
            "n3",
        ))
        .unwrap();
        assert_eq!(
            starting_detailed["args"]["activity"]["details"],
            "Starting Daily Driver"
        );
        assert_eq!(
            starting_detailed["args"]["activity"]["state"],
            "Fabric · Minecraft 1.21.4"
        );
        assert!(starting_detailed["args"]["activity"]
            .get("timestamps")
            .is_none());

        let starting_minimal: Value = serde_json::from_str(&build_activity_payload(
            &starting,
            DiscordRpcMode::Minimal,
            42,
            "n4",
        ))
        .unwrap();
        assert_eq!(
            starting_minimal["args"]["activity"]["details"],
            "Starting Minecraft"
        );
        assert!(starting_minimal["args"]["activity"].get("state").is_none());
        assert!(starting_minimal["args"]["activity"]
            .get("timestamps")
            .is_none());

        let in_game = DiscordPresence::InGame {
            instance_name: "Daily Driver".into(),
            loader: "Fabric".into(),
            mc_version: "1.21.4".into(),
            started_at: 2000,
        };
        let in_game_detailed: Value = serde_json::from_str(&build_activity_payload(
            &in_game,
            DiscordRpcMode::Detailed,
            99,
            "n5",
        ))
        .unwrap();
        assert_eq!(
            in_game_detailed["args"]["activity"]["details"],
            "In-Game · Daily Driver"
        );
        assert_eq!(
            in_game_detailed["args"]["activity"]["state"],
            "Fabric · Minecraft 1.21.4"
        );
        assert_eq!(
            in_game_detailed["args"]["activity"]["timestamps"]["start"],
            2000
        );

        let in_game_minimal: Value = serde_json::from_str(&build_activity_payload(
            &in_game,
            DiscordRpcMode::Minimal,
            99,
            "n6",
        ))
        .unwrap();
        assert_eq!(in_game_minimal["args"]["activity"]["details"], "In-Game");
        assert_eq!(
            in_game_minimal["args"]["activity"]["state"],
            "Minecraft 1.21.4"
        );
        assert_eq!(
            in_game_minimal["args"]["activity"]["timestamps"]["start"],
            2000
        );
    }

    #[test]
    fn disabled_manager_does_not_block_or_connect() {
        let mgr = DiscordRpcManager::new(DiscordRpcMode::Off);
        let st = mgr.status();
        assert_eq!(st.mode, DiscordRpcMode::Off);
        assert!(!st.enabled);
        assert!(!st.connected);
        assert_eq!(st.presence, "Off");
        mgr.set_starting("Test".into(), "Vanilla".into(), "1.21.4".into());
        mgr.set_in_game("Test".into(), "Vanilla".into(), "1.21.4".into());
        mgr.set_in_launcher();
        mgr.shutdown();
    }

    #[test]
    fn set_mode_off_updates_status_immediately() {
        let mgr = DiscordRpcManager::new_with_connector(
            DiscordRpcMode::Detailed,
            None,
            Box::new(|| Err("Discord IPC unavailable".to_string())),
        );
        mgr.set_mode(DiscordRpcMode::Off);
        let st = mgr.status();
        assert_eq!(st.mode, DiscordRpcMode::Off);
        assert!(!st.enabled);
        assert!(!st.connected);
        assert_eq!(st.presence, "Off");
        mgr.shutdown();
    }

    #[test]
    fn presence_summary_respects_mode_and_omits_empty_loader() {
        let launcher = DiscordPresence::InLauncher;
        assert_eq!(launcher.summary(DiscordRpcMode::Off), "Off");
        assert_eq!(launcher.summary(DiscordRpcMode::Minimal), "In Launcher");
        assert_eq!(launcher.summary(DiscordRpcMode::Detailed), "In Launcher");

        let in_game = DiscordPresence::InGame {
            instance_name: "Loser Lite".into(),
            loader: "".into(),
            mc_version: "1.21.4".into(),
            started_at: 2,
        };
        assert_eq!(
            in_game.summary(DiscordRpcMode::Minimal),
            "In-Game · MC 1.21.4"
        );
        assert_eq!(
            in_game.summary(DiscordRpcMode::Detailed),
            "In-Game · Loser Lite (MC 1.21.4)"
        );

        let payload: Value = serde_json::from_str(&build_activity_payload(
            &in_game,
            DiscordRpcMode::Detailed,
            7,
            "n3",
        ))
        .unwrap();
        assert_eq!(
            payload["args"]["activity"]["details"],
            "In-Game · Loser Lite"
        );
        assert_eq!(payload["args"]["activity"]["state"], "Minecraft 1.21.4");
    }

    fn wait_for_status<F>(
        state: &Arc<(Mutex<Vec<DiscordRpcStatus>>, std::sync::Condvar)>,
        timeout: Duration,
        predicate: F,
    ) -> DiscordRpcStatus
    where
        F: Fn(&DiscordRpcStatus) -> bool,
    {
        let (lock, cvar) = &**state;
        let guard = lock.lock().unwrap();
        let (guard, timeout_res) = cvar
            .wait_timeout_while(guard, timeout, |events| !events.iter().any(&predicate))
            .unwrap();
        assert!(
            !timeout_res.timed_out() || guard.iter().any(&predicate),
            "Timed out waiting for expected Discord RPC status; recorded: {:?}",
            *guard
        );
        guard.iter().rev().find(|s| predicate(s)).cloned().unwrap()
    }

    #[test]
    fn mode_switching_and_shutdown_sync_status_and_notify_listener() {
        let state = Arc::new((
            Mutex::new(Vec::<DiscordRpcStatus>::new()),
            std::sync::Condvar::new(),
        ));
        let state_ref = state.clone();
        let sink: DiscordStatusSink = Arc::new(move |status| {
            let (lock, cvar) = &*state_ref;
            lock.lock().unwrap().push(status);
            cvar.notify_all();
        });

        let mgr = DiscordRpcManager::new_with_connector(
            DiscordRpcMode::Off,
            Some(sink),
            Box::new(|| {
                Ok(DiscordIpcConnection {
                    stream: Box::new(MockTransport {
                        read_buf: std::io::Cursor::new(encode_frame(
                            OP_FRAME,
                            r#"{"cmd":"SET_ACTIVITY","evt":null}"#,
                        )),
                        written: Vec::new(),
                    }),
                })
            }),
        );
        mgr.set_mode(DiscordRpcMode::Minimal);
        let minimal_event = wait_for_status(&state, Duration::from_secs(5), |s| {
            s.mode == DiscordRpcMode::Minimal && s.enabled
        });
        assert_eq!(minimal_event.mode, DiscordRpcMode::Minimal);
        assert!(minimal_event.enabled);
        assert_eq!(minimal_event.presence, "In Launcher");

        mgr.set_mode(DiscordRpcMode::Detailed);
        let detailed_event = wait_for_status(&state, Duration::from_secs(5), |s| {
            s.mode == DiscordRpcMode::Detailed && s.enabled
        });
        assert_eq!(detailed_event.mode, DiscordRpcMode::Detailed);
        assert!(detailed_event.enabled);
        assert_eq!(detailed_event.presence, "In Launcher");

        mgr.set_mode(DiscordRpcMode::Off);
        let disabled_event = wait_for_status(&state, Duration::from_secs(5), |s| {
            s.mode == DiscordRpcMode::Off
                && !s.enabled
                && !s.connected
                && s.presence == "Off"
                && s.last_error.is_none()
        });
        assert_eq!(disabled_event.mode, DiscordRpcMode::Off);
        assert!(!disabled_event.enabled);
        assert!(!disabled_event.connected);
        assert_eq!(disabled_event.presence, "Off");
        assert!(disabled_event.last_error.is_none());

        mgr.shutdown();
        mgr.shutdown();

        let recorded = state.0.lock().unwrap();
        assert!(recorded.iter().any(|s| s.mode == DiscordRpcMode::Minimal));
        assert!(recorded.iter().any(|s| s.mode == DiscordRpcMode::Detailed));
        assert!(recorded
            .iter()
            .any(|s| s.mode == DiscordRpcMode::Off && !s.enabled && !s.connected));
    }

    struct MockTransport {
        read_buf: std::io::Cursor<Vec<u8>>,
        written: Vec<u8>,
    }

    impl Read for MockTransport {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            self.read_buf.read(buf)
        }
    }

    impl Write for MockTransport {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.written.extend_from_slice(buf);
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn send_activity_detects_close_eof_and_valid_frame() {
        let launcher = DiscordPresence::InLauncher;

        // Peer responds with OP_CLOSE
        let close_frame = encode_frame(OP_CLOSE, r#"{"code":1000,"message":"bye"}"#);
        let mut close_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(close_frame),
                written: Vec::new(),
            }),
        };
        let err = close_conn
            .send_activity(&launcher, DiscordRpcMode::Detailed)
            .unwrap_err();
        assert!(err.contains("closed IPC"));

        // Peer closes pipe (EOF)
        let mut eof_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(Vec::new()),
                written: Vec::new(),
            }),
        };
        assert!(eof_conn
            .send_activity(&launcher, DiscordRpcMode::Detailed)
            .is_err());

        // Peer responds with valid OP_FRAME
        let ok_frame = encode_frame(OP_FRAME, r#"{"cmd":"SET_ACTIVITY","evt":null}"#);
        let mut ok_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(ok_frame),
                written: Vec::new(),
            }),
        };
        assert!(ok_conn
            .send_activity(&launcher, DiscordRpcMode::Detailed)
            .is_ok());
    }
}
