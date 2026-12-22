use std::io::{Read, Write};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{json, Value};
use uuid::Uuid;

/// Discord Application ID for Loser Launcher Rich Presence.
pub const DISCORD_APP_ID: &str = "1584299417115295836";

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;

const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DiscordPresence {
    Idle {
        started_at: u64,
    },
    Playing {
        instance_name: String,
        loader: String,
        mc_version: String,
        started_at: u64,
    },
}

impl DiscordPresence {
    pub fn idle_now() -> Self {
        Self::Idle {
            started_at: current_unix_secs(),
        }
    }

    pub fn playing_now(instance_name: String, loader: String, mc_version: String) -> Self {
        Self::Playing {
            instance_name,
            loader,
            mc_version,
            started_at: current_unix_secs(),
        }
    }

    pub fn summary(&self) -> String {
        match self {
            Self::Idle { .. } => "In the menus".to_string(),
            Self::Playing { instance_name, .. } => format!("Playing {instance_name}"),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcStatus {
    pub enabled: bool,
    pub connected: bool,
    pub presence: String,
    pub last_error: Option<String>,
}

enum RpcCommand {
    SetEnabled(bool),
    SetPresence(DiscordPresence),
    Shutdown,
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

pub fn build_activity_payload(presence: &DiscordPresence, pid: u32, nonce: &str) -> String {
    let activity = match presence {
        DiscordPresence::Idle { started_at } => json!({
            "details": "In the menus",
            "timestamps": {
                "start": started_at,
            },
        }),
        DiscordPresence::Playing {
            instance_name,
            loader,
            mc_version,
            started_at,
        } => {
            let state_text = if loader.trim().is_empty() {
                format!("MC {mc_version}")
            } else {
                format!("{loader} · MC {mc_version}")
            };
            json!({
                "details": format!("Playing {instance_name}"),
                "state": state_text,
                "timestamps": {
                    "start": started_at,
                },
            })
        }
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
        let _ = conn.read_frame()?;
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

    fn send_activity(&mut self, presence: &DiscordPresence) -> Result<(), String> {
        let pid = std::process::id();
        let nonce = Uuid::new_v4().to_string();
        let payload = build_activity_payload(presence, pid, &nonce);
        let frame = encode_frame(OP_FRAME, &payload);
        self.stream
            .write_all(&frame)
            .map_err(|e| format!("Failed to send Discord activity: {e}"))?;
        let _ = self.stream.flush();
        let _ = self.read_frame();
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

#[derive(Clone)]
pub struct DiscordRpcManager {
    tx: Sender<RpcCommand>,
    status: Arc<Mutex<DiscordRpcStatus>>,
}

impl DiscordRpcManager {
    pub fn new(initial_enabled: bool) -> Self {
        let initial_presence = DiscordPresence::idle_now();
        let status = Arc::new(Mutex::new(DiscordRpcStatus {
            enabled: initial_enabled,
            connected: false,
            presence: if initial_enabled {
                initial_presence.summary()
            } else {
                "Disabled".to_string()
            },
            last_error: None,
        }));

        let (tx, rx) = mpsc::channel::<RpcCommand>();
        let status_ref = status.clone();

        let _ = std::thread::Builder::new()
            .name("discord-rpc".to_string())
            .spawn(move || {
                let mut enabled = initial_enabled;
                let mut presence = initial_presence;
                let mut conn: Option<DiscordIpcConnection> = None;
                let mut last_attempt: Option<Instant> = None;

                let sync_status = |enabled: bool,
                                   connected: bool,
                                   presence: &DiscordPresence,
                                   last_error: Option<String>| {
                    if let Ok(mut guard) = status_ref.lock() {
                        guard.enabled = enabled;
                        guard.connected = connected;
                        guard.presence = if enabled {
                            presence.summary()
                        } else {
                            "Disabled".to_string()
                        };
                        guard.last_error = last_error;
                    }
                };

                let try_connect_and_send = |conn: &mut Option<DiscordIpcConnection>,
                                            last_attempt: &mut Option<Instant>,
                                            presence: &DiscordPresence| {
                    if conn.is_none() {
                        *last_attempt = Some(Instant::now());
                        match DiscordIpcConnection::connect() {
                            Ok(c) => {
                                eprintln!("[Discord RPC] Connected to Discord IPC.");
                                *conn = Some(c);
                            }
                            Err(err) => {
                                sync_status(true, false, presence, Some(err));
                                return;
                            }
                        }
                    }

                    if let Some(c) = conn.as_mut() {
                        match c.send_activity(presence) {
                            Ok(()) => {
                                sync_status(true, true, presence, None);
                            }
                            Err(err) => {
                                eprintln!("[Discord RPC] Activity update failed: {err}");
                                *conn = None;
                                sync_status(true, false, presence, Some(err));
                            }
                        }
                    }
                };

                if enabled {
                    try_connect_and_send(&mut conn, &mut last_attempt, &presence);
                }

                loop {
                    let msg = if enabled && conn.is_none() {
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
                        Some(RpcCommand::SetEnabled(next_enabled)) => {
                            if enabled == next_enabled {
                                continue;
                            }
                            enabled = next_enabled;
                            if enabled {
                                last_attempt = None;
                                try_connect_and_send(&mut conn, &mut last_attempt, &presence);
                            } else {
                                if let Some(c) = conn.take() {
                                    c.clear_and_close();
                                }
                                sync_status(false, false, &presence, None);
                            }
                        }
                        Some(RpcCommand::SetPresence(next_presence)) => {
                            presence = next_presence;
                            if enabled {
                                try_connect_and_send(&mut conn, &mut last_attempt, &presence);
                            } else {
                                sync_status(false, false, &presence, None);
                            }
                        }
                        Some(RpcCommand::Shutdown) => {
                            if let Some(c) = conn.take() {
                                c.clear_and_close();
                            }
                            sync_status(enabled, false, &presence, None);
                            break;
                        }
                        None => {
                            if enabled && conn.is_none() {
                                try_connect_and_send(&mut conn, &mut last_attempt, &presence);
                            }
                        }
                    }
                }
            });

        Self { tx, status }
    }

    pub fn set_enabled(&self, enabled: bool) {
        if let Ok(mut guard) = self.status.lock() {
            guard.enabled = enabled;
            if !enabled {
                guard.connected = false;
                guard.presence = "Disabled".to_string();
                guard.last_error = None;
            } else {
                guard.last_error = None;
            }
        }
        let _ = self.tx.send(RpcCommand::SetEnabled(enabled));
    }

    pub fn set_idle(&self) {
        let _ = self
            .tx
            .send(RpcCommand::SetPresence(DiscordPresence::idle_now()));
    }

    pub fn set_playing(&self, instance_name: String, loader: String, mc_version: String) {
        let _ = self.tx.send(RpcCommand::SetPresence(DiscordPresence::playing_now(
            instance_name,
            loader,
            mc_version,
        )));
    }

    pub fn shutdown(&self) {
        let _ = self.tx.send(RpcCommand::Shutdown);
    }

    pub fn status(&self) -> DiscordRpcStatus {
        self.status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| DiscordRpcStatus {
                enabled: false,
                connected: false,
                presence: "Disabled".to_string(),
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
    fn builds_idle_and_playing_activity_payloads() {
        let idle = DiscordPresence::Idle { started_at: 1000 };
        let idle_json: Value =
            serde_json::from_str(&build_activity_payload(&idle, 42, "n1")).unwrap();
        assert_eq!(idle_json["cmd"], "SET_ACTIVITY");
        assert_eq!(idle_json["args"]["pid"], 42);
        assert_eq!(idle_json["args"]["activity"]["details"], "In the menus");
        assert_eq!(idle_json["args"]["activity"]["timestamps"]["start"], 1000);
        assert!(idle_json["args"]["activity"].get("state").is_none());

        let playing = DiscordPresence::Playing {
            instance_name: "Daily Driver".into(),
            loader: "Fabric".into(),
            mc_version: "1.21.4".into(),
            started_at: 2000,
        };
        let play_json: Value =
            serde_json::from_str(&build_activity_payload(&playing, 99, "n2")).unwrap();
        assert_eq!(
            play_json["args"]["activity"]["details"],
            "Playing Daily Driver"
        );
        assert_eq!(play_json["args"]["activity"]["state"], "Fabric · MC 1.21.4");
        assert_eq!(play_json["args"]["activity"]["timestamps"]["start"], 2000);
    }

    #[test]
    fn disabled_manager_does_not_block_or_connect() {
        let mgr = DiscordRpcManager::new(false);
        let st = mgr.status();
        assert!(!st.enabled);
        assert!(!st.connected);
        assert_eq!(st.presence, "Disabled");
        mgr.set_playing("Test".into(), "Vanilla".into(), "1.21.4".into());
        mgr.set_idle();
        mgr.shutdown();
    }

    #[test]
    fn set_enabled_false_updates_status_immediately() {
        let mgr = DiscordRpcManager::new(true);
        mgr.set_enabled(false);
        let st = mgr.status();
        assert!(!st.enabled);
        assert!(!st.connected);
        assert_eq!(st.presence, "Disabled");
        mgr.shutdown();
    }
}
