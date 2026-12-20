use std::sync::mpsc::{self, Sender};

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};

/// Public default Discord Application ID used when user does not configure a custom ID.
pub const DEFAULT_DISCORD_APP_ID: &str = "1320000000000000000";

enum RpcCommand {
    Configure {
        enabled: bool,
        app_id: Option<String>,
    },
    SetIdle,
    SetPlaying {
        instance_name: String,
        mc_version: String,
        loader: String,
        start_unix_secs: i64,
    },
}

#[derive(Clone)]
pub struct DiscordRpcManager {
    tx: Sender<RpcCommand>,
}

impl DiscordRpcManager {
    pub fn new(initial_enabled: bool, initial_app_id: Option<String>) -> Self {
        let (tx, rx) = mpsc::channel::<RpcCommand>();

        std::thread::spawn(move || {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
                let mut enabled = initial_enabled;
                let mut app_id = normalize_app_id(initial_app_id);
                let mut client: Option<DiscordIpcClient> = None;

                let ensure_connected = |client: &mut Option<DiscordIpcClient>, id: &str| -> bool {
                    if client.is_some() {
                        return true;
                    }
                    let mut ipc = DiscordIpcClient::new(id);
                    if ipc.connect().is_ok() {
                        *client = Some(ipc);
                        true
                    } else {
                        false
                    }
                };

                let disconnect = |client: &mut Option<DiscordIpcClient>| {
                    if let Some(mut ipc) = client.take() {
                        let _ = ipc.clear_activity();
                        let _ = ipc.close();
                    }
                };

                let send_idle = |client: &mut Option<DiscordIpcClient>, enabled: bool, id: &str| {
                    if !enabled {
                        disconnect(client);
                        return;
                    }
                    for attempt in 0..2 {
                        if !ensure_connected(client, id) {
                            return;
                        }
                        if let Some(ipc) = client.as_mut() {
                            let act = activity::Activity::new()
                                .details("In Launcher")
                                .state("Loser Launcher");
                            if ipc.set_activity(act).is_ok() {
                                return;
                            }
                            disconnect(client);
                            if attempt == 1 {
                                return;
                            }
                        }
                    }
                };

                // Initial presence attempt (silently ignored if Discord is not running)
                if enabled {
                    send_idle(&mut client, enabled, &app_id);
                }

                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        RpcCommand::Configure {
                            enabled: next_enabled,
                            app_id: next_app_id,
                        } => {
                            let resolved = normalize_app_id(next_app_id);
                            if resolved != app_id {
                                disconnect(&mut client);
                                app_id = resolved;
                            }
                            enabled = next_enabled;
                            send_idle(&mut client, enabled, &app_id);
                        }
                        RpcCommand::SetIdle => {
                            send_idle(&mut client, enabled, &app_id);
                        }
                        RpcCommand::SetPlaying {
                            instance_name,
                            mc_version,
                            loader,
                            start_unix_secs,
                        } => {
                            if !enabled {
                                disconnect(&mut client);
                                continue;
                            }
                            for attempt in 0..2 {
                                if !ensure_connected(&mut client, &app_id) {
                                    break;
                                }
                                if let Some(ipc) = client.as_mut() {
                                    let details = format!("Playing {instance_name}");
                                    let state = format!("{mc_version} ({loader})");
                                    let ts = activity::Timestamps::new().start(start_unix_secs);
                                    let act = activity::Activity::new()
                                        .details(&details)
                                        .state(&state)
                                        .timestamps(ts);
                                    if ipc.set_activity(act).is_ok() {
                                        break;
                                    }
                                    disconnect(&mut client);
                                    if attempt == 1 {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }

                disconnect(&mut client);
            }));
        });

        Self { tx }
    }

    pub fn configure(&self, enabled: bool, app_id: Option<String>) {
        let _ = self.tx.send(RpcCommand::Configure { enabled, app_id });
    }

    pub fn set_idle(&self) {
        let _ = self.tx.send(RpcCommand::SetIdle);
    }

    pub fn set_playing(&self, instance_name: &str, mc_version: &str, loader: &str) {
        let start_unix_secs = chrono::Utc::now().timestamp();
        let _ = self.tx.send(RpcCommand::SetPlaying {
            instance_name: instance_name.to_string(),
            mc_version: mc_version.to_string(),
            loader: loader.to_string(),
            start_unix_secs,
        });
    }
}

fn normalize_app_id(raw: Option<String>) -> String {
    raw.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_DISCORD_APP_ID.to_string())
}
