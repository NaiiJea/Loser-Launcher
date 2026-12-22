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
const SYNC_WAIT_TIMEOUT: Duration = Duration::from_millis(600);
const SHUTDOWN_WAIT_TIMEOUT: Duration = Duration::from_millis(500);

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcStatus {
    pub enabled: bool,
    pub connected: bool,
    pub presence: String,
    pub last_error: Option<String>,
}

pub type DiscordStatusSink = Arc<dyn Fn(DiscordRpcStatus) + Send + Sync>;

enum RpcCommand {
    SetEnabled {
        enabled: bool,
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

    fn send_activity(&mut self, presence: &DiscordPresence) -> Result<(), String> {
        let pid = std::process::id();
        let nonce = Uuid::new_v4().to_string();
        let payload = build_activity_payload(presence, pid, &nonce);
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
    pub fn new(initial_enabled: bool) -> Self {
        Self::new_with_listener(initial_enabled, None)
    }

    pub fn new_with_listener(initial_enabled: bool, listener: Option<DiscordStatusSink>) -> Self {
        Self::new_with_connector(
            initial_enabled,
            listener,
            Box::new(DiscordIpcConnection::connect),
        )
    }

    fn new_with_connector(
        initial_enabled: bool,
        listener: Option<DiscordStatusSink>,
        connector: IpcConnector,
    ) -> Self {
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
        let thread_listener = listener.clone();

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
                    let next_status = DiscordRpcStatus {
                        enabled,
                        connected,
                        presence: if enabled {
                            presence.summary()
                        } else {
                            "Disabled".to_string()
                        },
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

                let try_connect_and_send = |conn: &mut Option<DiscordIpcConnection>,
                                            last_attempt: &mut Option<Instant>,
                                            presence: &DiscordPresence| {
                    if conn.is_none() {
                        *last_attempt = Some(Instant::now());
                        match connector() {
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
                        Some(RpcCommand::SetEnabled {
                            enabled: next_enabled,
                            ack,
                        }) => {
                            if enabled != next_enabled {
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
                            if let Some(ack_tx) = ack {
                                let _ = ack_tx.send(());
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
                        Some(RpcCommand::Shutdown { ack }) => {
                            if let Some(c) = conn.take() {
                                c.clear_and_close();
                            }
                            sync_status(enabled, false, &presence, None);
                            if let Some(ack_tx) = ack {
                                let _ = ack_tx.send(());
                            }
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

        Self {
            tx,
            status,
            listener,
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        let (ack_tx, ack_rx) = mpsc::channel();
        let synced = self
            .tx
            .send(RpcCommand::SetEnabled {
                enabled,
                ack: Some(ack_tx),
            })
            .is_ok()
            && ack_rx.recv_timeout(SYNC_WAIT_TIMEOUT).is_ok();

        if !synced {
            let updated = if let Ok(mut guard) = self.status.lock() {
                let prev = guard.clone();
                guard.enabled = enabled;
                if !enabled {
                    guard.connected = false;
                    guard.presence = "Disabled".to_string();
                    guard.last_error = None;
                } else if guard.presence == "Disabled" {
                    guard.presence = "In the menus".to_string();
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
        let mgr = DiscordRpcManager::new_with_connector(
            true,
            None,
            Box::new(|| Err("Discord IPC unavailable".to_string())),
        );
        mgr.set_enabled(false);
        let st = mgr.status();
        assert!(!st.enabled);
        assert!(!st.connected);
        assert_eq!(st.presence, "Disabled");
        mgr.shutdown();
    }

    #[test]
    fn presence_summary_uses_english_strings() {
        let idle = DiscordPresence::Idle { started_at: 1 };
        assert_eq!(idle.summary(), "In the menus");

        let playing = DiscordPresence::Playing {
            instance_name: "Loser Lite".into(),
            loader: "".into(),
            mc_version: "1.21.4".into(),
            started_at: 2,
        };
        assert_eq!(playing.summary(), "Playing Loser Lite");

        let payload: Value =
            serde_json::from_str(&build_activity_payload(&playing, 7, "n3")).unwrap();
        assert_eq!(payload["args"]["activity"]["details"], "Playing Loser Lite");
        assert_eq!(payload["args"]["activity"]["state"], "MC 1.21.4");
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
    fn toggle_and_shutdown_sync_status_and_notify_listener() {
        let state = Arc::new((Mutex::new(Vec::<DiscordRpcStatus>::new()), std::sync::Condvar::new()));
        let state_ref = state.clone();
        let sink: DiscordStatusSink = Arc::new(move |status| {
            let (lock, cvar) = &*state_ref;
            lock.lock().unwrap().push(status);
            cvar.notify_all();
        });

        let mgr = DiscordRpcManager::new_with_connector(
            false,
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
        mgr.set_enabled(true);
        let enabled_event = wait_for_status(&state, Duration::from_secs(5), |s| {
            s.enabled && (s.connected || s.last_error.is_some())
        });
        assert!(enabled_event.enabled);
        assert_eq!(enabled_event.presence, "In the menus");
        assert!(enabled_event.connected || enabled_event.last_error.is_some());

        let enabled_status = mgr.status();
        assert!(enabled_status.enabled);
        assert_eq!(enabled_status.presence, "In the menus");
        assert!(enabled_status.connected || enabled_status.last_error.is_some());

        mgr.set_enabled(false);
        let disabled_event = wait_for_status(&state, Duration::from_secs(5), |s| {
            !s.enabled && !s.connected && s.presence == "Disabled" && s.last_error.is_none()
        });
        assert!(!disabled_event.enabled);
        assert!(!disabled_event.connected);
        assert_eq!(disabled_event.presence, "Disabled");
        assert!(disabled_event.last_error.is_none());

        let disabled_status = mgr.status();
        assert!(!disabled_status.enabled);
        assert!(!disabled_status.connected);
        assert_eq!(disabled_status.presence, "Disabled");
        assert!(disabled_status.last_error.is_none());

        mgr.shutdown();
        mgr.shutdown();

        let recorded = state.0.lock().unwrap();
        assert!(recorded.iter().any(|s| s.enabled));
        assert!(recorded
            .iter()
            .any(|s| !s.enabled && !s.connected && s.presence == "Disabled"));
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
        let idle = DiscordPresence::Idle { started_at: 123 };

        // Peer responds with OP_CLOSE
        let close_frame = encode_frame(OP_CLOSE, r#"{"code":1000,"message":"bye"}"#);
        let mut close_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(close_frame),
                written: Vec::new(),
            }),
        };
        let err = close_conn.send_activity(&idle).unwrap_err();
        assert!(err.contains("closed IPC"));

        // Peer closes pipe (EOF)
        let mut eof_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(Vec::new()),
                written: Vec::new(),
            }),
        };
        assert!(eof_conn.send_activity(&idle).is_err());

        // Peer responds with valid OP_FRAME
        let ok_frame = encode_frame(OP_FRAME, r#"{"cmd":"SET_ACTIVITY","evt":null}"#);
        let mut ok_conn = DiscordIpcConnection {
            stream: Box::new(MockTransport {
                read_buf: std::io::Cursor::new(ok_frame),
                written: Vec::new(),
            }),
        };
        assert!(ok_conn.send_activity(&idle).is_ok());
    }
}
