use std::fmt;
use std::path::Path;

use md5::{Digest, Md5};
use portablemc::msa;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

use crate::commands::AppState;
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

/// PortableMC's standard public OAuth2 client identifier (not a secret).
/// Allows out-of-the-box Microsoft Device Code Flow without manual Azure setup.
/// Users can override this by setting `LOSER_MS_CLIENT_ID`.
pub const PORTABLEMC_PUBLIC_CLIENT_ID: &str = "708e91b5-99f8-4a1d-80ec-e746cbb24771";

const DEFAULT_DEVICE_CODE_EXPIRES_SECS: u64 = 900;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum AccountType {
    Offline,
    Microsoft,
}

/// Non-secret account DTO exposed to the frontend and events.
/// Tokens are NEVER included here.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub account_type: AccountType,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodeResponse {
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MsAuthErrorEvent {
    pub message: String,
}

/// Launch credentials resolved right before spawning Minecraft.
/// Implements a redacted `Debug` impl so `access_token` is never printed in logs.
#[derive(Clone)]
pub struct AuthenticatedSession {
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    pub xuid: String,
    pub account_type: AccountType,
}

impl fmt::Debug for AuthenticatedSession {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AuthenticatedSession")
            .field("username", &self.username)
            .field("uuid", &self.uuid)
            .field("access_token", &"[REDACTED]")
            .field("xuid", &self.xuid)
            .field("account_type", &self.account_type)
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OfflineAccountRecord {
    id: String,
    username: String,
    uuid: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountsStateFile {
    active_id: Option<String>,
    #[serde(default)]
    offline_accounts: Vec<OfflineAccountRecord>,
}

/// Returns `LOSER_MS_CLIENT_ID` if set and non-empty, otherwise PortableMC's public client ID.
pub fn effective_ms_client_id() -> String {
    std::env::var("LOSER_MS_CLIENT_ID")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| PORTABLEMC_PUBLIC_CLIENT_ID.to_string())
}

/// Compute authentic Minecraft offline UUID (UUID v3 from MD5("OfflinePlayer:" + username)).
pub fn offline_uuid(username: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(format!("OfflinePlayer:{username}").as_bytes());
    let mut bytes: [u8; 16] = hasher.finalize().into();
    bytes[6] = (bytes[6] & 0x0f) | 0x30; // version 3
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
    Uuid::from_bytes(bytes).to_string()
}

pub fn validate_offline_username(username: &str) -> LauncherResult<String> {
    let trimmed = username.trim();
    let valid_len = (3..=16).contains(&trimmed.len());
    let valid_chars = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_');
    if !valid_len || !valid_chars {
        return Err(LauncherError::InvalidInput(
            "Username must be 3–16 letters, numbers, or underscores".into(),
        ));
    }
    Ok(trimmed.to_string())
}

fn format_msa_error(err: msa::AuthError) -> String {
    match err {
        msa::AuthError::Declined => "Microsoft sign-in request was declined.".into(),
        msa::AuthError::TimedOut => "Device code expired before sign-in completed. Please try again.".into(),
        msa::AuthError::OutdatedToken => "Microsoft session expired. Please sign in again.".into(),
        msa::AuthError::DoesNotOwnGame => {
            "This Microsoft account does not own Minecraft: Java Edition.".into()
        }
        msa::AuthError::InvalidStatus(code) => {
            format!("Microsoft authentication service returned HTTP {code}.")
        }
        msa::AuthError::Unknown(msg) => format!("Microsoft authentication failed: {msg}"),
        msa::AuthError::Internal(e) => format!("Microsoft authentication network error: {e}"),
        other => format!("Microsoft authentication error: {other}"),
    }
}

#[cfg(unix)]
fn restrict_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if path.exists() {
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
}

#[cfg(not(unix))]
fn restrict_file_permissions(_path: &Path) {}

/// Run a blocking `portablemc::msa` closure on a dedicated OS thread.
/// Necessary because `portablemc::msa` internally creates its own Tokio runtime
/// via `portablemc::tokio::sync`, which panics if invoked directly inside Tauri's runtime
/// or inside `tokio::task::spawn_blocking`.
async fn run_msa_thread<T, F>(f: F) -> LauncherResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, msa::AuthError> + Send + 'static,
{
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    match rx.await {
        Ok(Ok(val)) => Ok(val),
        Ok(Err(err)) => Err(LauncherError::Auth(format_msa_error(err))),
        Err(_) => Err(LauncherError::Auth(
            "Microsoft authentication worker thread terminated unexpectedly.".into(),
        )),
    }
}

#[derive(Clone)]
pub struct AccountManager {
    paths: AppPaths,
    file_lock: std::sync::Arc<std::sync::Mutex<()>>,
    login_seq: std::sync::Arc<std::sync::atomic::AtomicU64>,
    cancel_notify: std::sync::Arc<tokio::sync::Notify>,
}

impl AccountManager {
    pub fn new(paths: AppPaths) -> Self {
        Self {
            paths,
            file_lock: std::sync::Arc::new(std::sync::Mutex::new(())),
            login_seq: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0)),
            cancel_notify: std::sync::Arc::new(tokio::sync::Notify::new()),
        }
    }

    pub fn next_login_attempt(
        &self,
    ) -> (
        u64,
        std::sync::Arc<std::sync::atomic::AtomicU64>,
        std::sync::Arc<tokio::sync::Notify>,
    ) {
        let id = self
            .login_seq
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            + 1;
        self.cancel_notify.notify_waiters();
        (id, self.login_seq.clone(), self.cancel_notify.clone())
    }

    pub fn cancel_login(&self) {
        self.login_seq
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        self.cancel_notify.notify_waiters();
    }

    pub fn msa_db(&self) -> msa::Database {
        msa::Database::new(self.paths.msa_db_file())
    }

    fn read_state(&self) -> LauncherResult<AccountsStateFile> {
        let file = self.paths.accounts_file();
        if !file.exists() {
            return Ok(AccountsStateFile::default());
        }
        let raw = std::fs::read_to_string(file)?;
        if raw.trim().is_empty() {
            return Ok(AccountsStateFile::default());
        }
        if let Ok(parsed) = serde_json::from_str::<AccountsStateFile>(&raw) {
            return Ok(parsed);
        }
        // Backwards compatibility with Phase 1 Vec<Account> accounts.json
        if let Ok(legacy) = serde_json::from_str::<Vec<Account>>(&raw) {
            let active_id = legacy.iter().find(|a| a.is_active).map(|a| a.id.clone());
            let offline_accounts = legacy
                .into_iter()
                .filter(|a| a.account_type == AccountType::Offline)
                .map(|a| OfflineAccountRecord {
                    id: a.id,
                    username: a.username,
                    uuid: a.uuid,
                })
                .collect();
            return Ok(AccountsStateFile {
                active_id,
                offline_accounts,
            });
        }
        Ok(AccountsStateFile::default())
    }

    fn write_state(&self, state: &AccountsStateFile) -> LauncherResult<()> {
        let target = self.paths.accounts_file();
        let tmp = target.with_file_name(format!("accounts.{}.tmp", Uuid::new_v4()));
        std::fs::write(&tmp, serde_json::to_string_pretty(state)?)?;
        restrict_file_permissions(&tmp);
        if let Err(err) = std::fs::rename(&tmp, &target) {
            if target.exists() && std::fs::remove_file(&target).is_ok() {
                if let Err(retry_err) = std::fs::rename(&tmp, &target) {
                    let _ = std::fs::remove_file(&tmp);
                    return Err(retry_err.into());
                }
            } else {
                let _ = std::fs::remove_file(&tmp);
                return Err(err.into());
            }
        }
        restrict_file_permissions(&target);
        Ok(())
    }

    fn store_msa_account(&self, msa_account: msa::Account) -> LauncherResult<Account> {
        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| LauncherError::Auth("Account store lock poisoned".into()))?;
        let uuid_str = msa_account.uuid().to_string();
        let username = msa_account.username().to_string();
        let db = self.msa_db();
        db.store(msa_account)
            .map_err(|e| LauncherError::Auth(format!("Failed to save Microsoft account: {e}")))?;
        restrict_file_permissions(db.file());

        let mut state = self.read_state()?;
        state.active_id = Some(uuid_str.clone());
        self.write_state(&state)?;

        Ok(Account {
            id: uuid_str.clone(),
            username,
            uuid: uuid_str,
            account_type: AccountType::Microsoft,
            is_active: true,
        })
    }

    fn list_unlocked(&self) -> LauncherResult<Vec<Account>> {
        let state = self.read_state()?;
        let mut accounts = Vec::new();

        // 1. Load Microsoft accounts from portablemc::msa::Database
        if let Ok(iter) = self.msa_db().load_iter() {
            for acc in iter {
                let uuid_str = acc.uuid().to_string();
                accounts.push(Account {
                    id: uuid_str.clone(),
                    username: acc.username().to_string(),
                    uuid: uuid_str,
                    account_type: AccountType::Microsoft,
                    is_active: false,
                });
            }
        }

        // 2. Load Offline accounts from accounts.json
        for off in &state.offline_accounts {
            accounts.push(Account {
                id: off.id.clone(),
                username: off.username.clone(),
                uuid: off.uuid.clone(),
                account_type: AccountType::Offline,
                is_active: false,
            });
        }

        // Mark active account (fallback to first if active_id was removed)
        if let Some(ref active_id) = state.active_id {
            if let Some(found) = accounts.iter_mut().find(|a| &a.id == active_id) {
                found.is_active = true;
            } else if let Some(first) = accounts.first_mut() {
                first.is_active = true;
            }
        } else if let Some(first) = accounts.first_mut() {
            first.is_active = true;
        }

        Ok(accounts)
    }

    /// List all saved Microsoft and Offline accounts (without exposing any tokens).
    pub fn list(&self) -> LauncherResult<Vec<Account>> {
        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| LauncherError::Auth("Account store lock poisoned".into()))?;
        self.list_unlocked()
    }

    pub fn active(&self) -> LauncherResult<Option<Account>> {
        let list = self.list()?;
        Ok(list
            .iter()
            .find(|a| a.is_active)
            .cloned()
            .or_else(|| list.into_iter().next()))
    }

    pub fn create_offline(&self, username: &str) -> LauncherResult<Account> {
        let clean = validate_offline_username(username)?;
        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| LauncherError::Auth("Account store lock poisoned".into()))?;
        let mut state = self.read_state()?;
        let id = Uuid::new_v4().to_string();
        let uuid = offline_uuid(&clean);
        state.offline_accounts.push(OfflineAccountRecord {
            id: id.clone(),
            username: clean.clone(),
            uuid: uuid.clone(),
        });
        state.active_id = Some(id.clone());
        self.write_state(&state)?;

        Ok(Account {
            id,
            username: clean,
            uuid,
            account_type: AccountType::Offline,
            is_active: true,
        })
    }

    pub fn set_active(&self, account_id: &str) -> LauncherResult<Account> {
        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| LauncherError::Auth("Account store lock poisoned".into()))?;
        let list = self.list_unlocked()?;
        let Some(mut found) = list.into_iter().find(|a| a.id == account_id) else {
            return Err(LauncherError::NotFound(format!(
                "Account '{account_id}' not found"
            )));
        };
        let mut state = self.read_state()?;
        state.active_id = Some(account_id.to_string());
        self.write_state(&state)?;
        found.is_active = true;
        Ok(found)
    }

    pub fn remove(&self, account_id: &str) -> LauncherResult<()> {
        let _guard = self
            .file_lock
            .lock()
            .map_err(|_| LauncherError::Auth("Account store lock poisoned".into()))?;
        let mut removed = false;

        // Try removing from Microsoft Database if ID parses as UUID
        if let Ok(uuid) = Uuid::parse_str(account_id) {
            let db = self.msa_db();
            if let Ok(Some(_)) = db.remove_from_uuid(uuid) {
                restrict_file_permissions(db.file());
                removed = true;
            }
        }

        let mut state = self.read_state()?;
        if !removed {
            if let Some(pos) = state.offline_accounts.iter().position(|a| a.id == account_id) {
                state.offline_accounts.remove(pos);
                removed = true;
            }
        }

        if !removed {
            return Err(LauncherError::NotFound(format!(
                "Account '{account_id}' not found"
            )));
        }

        if state.active_id.as_deref() == Some(account_id) {
            state.active_id = None;
        }
        self.write_state(&state)?;

        // Pick next available account as active
        if let Some(first) = self.list_unlocked()?.first() {
            let mut next_state = self.read_state()?;
            next_state.active_id = Some(first.id.clone());
            self.write_state(&next_state)?;
        }

        Ok(())
    }

    /// Refresh the active Microsoft account token if outdated, returning the updated session.
    /// Offline accounts are returned directly without network calls.
    pub async fn resolve_launch_session(&self) -> LauncherResult<AuthenticatedSession> {
        let active = self.active()?.ok_or_else(|| {
            LauncherError::Auth(
                "No account selected. Sign in with Microsoft or add an Offline account first."
                    .into(),
            )
        })?;

        match active.account_type {
            AccountType::Offline => Ok(AuthenticatedSession {
                username: active.username,
                uuid: active.uuid,
                access_token: "0".to_string(),
                xuid: "0".to_string(),
                account_type: AccountType::Offline,
            }),
            AccountType::Microsoft => {
                let uuid = Uuid::parse_str(&active.uuid).map_err(|_| {
                    LauncherError::Auth("Stored Microsoft account UUID is invalid.".into())
                })?;
                let db = self.msa_db();
                let msa_account = db
                    .load_from_uuid(uuid)
                    .map_err(|e| LauncherError::Auth(format!("Failed to read account DB: {e}")))?
                    .ok_or_else(|| {
                        LauncherError::Auth(
                            "Microsoft account credentials missing. Please sign in again.".into(),
                        )
                    })?;

                let refreshed = run_msa_thread(move || {
                    let mut acc = msa_account;
                    match acc.request_profile() {
                        Ok(()) => Ok(acc),
                        Err(msa::AuthError::OutdatedToken) => {
                            acc.request_refresh()?;
                            Ok(acc)
                        }
                        Err(err) => Err(err),
                    }
                })
                .await?;

                let session = AuthenticatedSession {
                    username: refreshed.username().to_string(),
                    uuid: refreshed.uuid().to_string(),
                    access_token: refreshed.access_token().to_string(),
                    xuid: refreshed.xuid().to_string(),
                    account_type: AccountType::Microsoft,
                };

                // Persist updated username / refreshed tokens
                self.store_msa_account(refreshed)?;
                Ok(session)
            }
        }
    }

    pub async fn refresh_active_account(&self) -> LauncherResult<Account> {
        let session = self.resolve_launch_session().await?;
        Ok(Account {
            id: if session.account_type == AccountType::Microsoft {
                session.uuid.clone()
            } else {
                self.active()?
                    .map(|a| a.id)
                    .unwrap_or_else(|| session.uuid.clone())
            },
            username: session.username,
            uuid: session.uuid,
            account_type: session.account_type,
            is_active: true,
        })
    }
}

// ---------------------------------------------------------------------------
// Tauri Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn start_ms_login(
    app: AppHandle,
    state: State<'_, AppState>,
) -> LauncherResult<DeviceCodeResponse> {
    let (attempt_id, seq_ref, notify_ref) = state.accounts.next_login_attempt();
    let client_id = effective_ms_client_id();
    let flow = run_msa_thread(move || {
        let auth = msa::Auth::new(&client_id);
        auth.request_device_code()
    })
    .await?;

    // User closed the modal or started a newer attempt while requesting the device code.
    if seq_ref.load(std::sync::atomic::Ordering::SeqCst) != attempt_id {
        return Err(LauncherError::Auth("Microsoft sign-in cancelled.".into()));
    }

    let response = DeviceCodeResponse {
        user_code: flow.user_code().to_string(),
        verification_uri: flow.verification_uri().to_string(),
        expires_in: DEFAULT_DEVICE_CODE_EXPIRES_SECS,
        message: flow.message().to_string(),
    };

    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = tx.send(flow.wait());
    });

    let mgr = state.accounts.clone();
    tokio::spawn(async move {
        let timeout = tokio::time::sleep(std::time::Duration::from_secs(
            DEFAULT_DEVICE_CODE_EXPIRES_SECS + 15,
        ));
        tokio::pin!(timeout);
        tokio::pin!(rx);

        loop {
            let notified = notify_ref.notified();
            tokio::select! {
                _ = notified => {
                    if seq_ref.load(std::sync::atomic::Ordering::SeqCst) != attempt_id {
                        return;
                    }
                }
                _ = &mut timeout => {
                    if seq_ref.load(std::sync::atomic::Ordering::SeqCst) == attempt_id {
                        seq_ref.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                        let _ = app.emit(
                            "auth:ms-error",
                            MsAuthErrorEvent {
                                message: "Device code expired before sign-in completed. Please try again.".into(),
                            },
                        );
                    }
                    return;
                }
                res = &mut rx => {
                    if seq_ref.load(std::sync::atomic::Ordering::SeqCst) != attempt_id {
                        return;
                    }
                    match res {
                        Ok(Ok(msa_account)) => match mgr.store_msa_account(msa_account) {
                            Ok(account) => {
                                let _ = app.emit("auth:ms-complete", account);
                            }
                            Err(err) => {
                                let _ = app.emit(
                                    "auth:ms-error",
                                    MsAuthErrorEvent {
                                        message: err.to_string(),
                                    },
                                );
                            }
                        },
                        Ok(Err(err)) => {
                            let _ = app.emit(
                                "auth:ms-error",
                                MsAuthErrorEvent {
                                    message: format_msa_error(err),
                                },
                            );
                        }
                        Err(_) => {
                            let _ = app.emit(
                                "auth:ms-error",
                                MsAuthErrorEvent {
                                    message: "Microsoft authentication worker terminated unexpectedly.".into(),
                                },
                            );
                        }
                    }
                    return;
                }
            }
        }
    });

    Ok(response)
}

#[tauri::command]
pub fn cancel_ms_login(state: State<'_, AppState>) -> LauncherResult<()> {
    state.accounts.cancel_login();
    Ok(())
}

#[tauri::command]
pub fn get_accounts(state: State<'_, AppState>) -> LauncherResult<Vec<Account>> {
    state.accounts.list()
}

#[tauri::command]
pub fn create_offline_account(
    state: State<'_, AppState>,
    username: String,
) -> LauncherResult<Account> {
    state.accounts.create_offline(&username)
}

#[tauri::command]
pub fn set_active_account(
    state: State<'_, AppState>,
    account_id: String,
) -> LauncherResult<Account> {
    state.accounts.set_active(&account_id)
}

#[tauri::command]
pub fn remove_account(state: State<'_, AppState>, account_id: String) -> LauncherResult<()> {
    state.accounts.remove(&account_id)
}

#[tauri::command]
pub async fn refresh_active_account(state: State<'_, AppState>) -> LauncherResult<Account> {
    state.accounts.refresh_active_account().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn offline_uuid_matches_minecraft_md5_v3_spec() {
        assert_eq!(offline_uuid("Steve"), "5627dd98-e6be-3c21-b8a8-e92344183641");
        let u = offline_uuid("Steve");
        assert_eq!(u.len(), 36);
        assert_eq!(&u[14..15], "3");
        assert_ne!(u, offline_uuid("Alex"));
    }

    #[test]
    fn validates_offline_usernames() {
        assert!(validate_offline_username("Loser_99").is_ok());
        assert!(validate_offline_username("ab").is_err());
        assert!(validate_offline_username("way_too_long_username_123").is_err());
        assert!(validate_offline_username("bad name!").is_err());
    }

    #[test]
    fn effective_client_id_defaults_to_portablemc_public_id() {
        if std::env::var("LOSER_MS_CLIENT_ID").is_err() {
            assert_eq!(effective_ms_client_id(), PORTABLEMC_PUBLIC_CLIENT_ID);
        }
        assert!(!effective_ms_client_id().is_empty());
    }

    #[test]
    fn authenticated_session_debug_redacts_token() {
        let session = AuthenticatedSession {
            username: "Notch".into(),
            uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5".into(),
            access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SUPER_SECRET_TOKEN".into(),
            xuid: "2535400000000000".into(),
            account_type: AccountType::Microsoft,
        };
        let dbg = format!("{session:?}");
        assert!(!dbg.contains("SUPER_SECRET_TOKEN"));
        assert!(dbg.contains("[REDACTED]"));
    }

    #[test]
    fn cancel_login_invalidates_previous_attempt() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let mgr = AccountManager::new(paths);

        let (attempt_1, seq, _) = mgr.next_login_attempt();
        assert_eq!(seq.load(std::sync::atomic::Ordering::SeqCst), attempt_1);

        mgr.cancel_login();
        assert_ne!(seq.load(std::sync::atomic::Ordering::SeqCst), attempt_1);

        let (attempt_2, _, _) = mgr.next_login_attempt();
        assert!(attempt_2 > attempt_1);
    }

    #[test]
    fn account_manager_offline_crud_and_switching() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let mgr = AccountManager::new(paths);

        let a1 = mgr.create_offline("PlayerOne").unwrap();
        assert!(a1.is_active);
        let a2 = mgr.create_offline("PlayerTwo").unwrap();
        assert!(a2.is_active);
        assert_eq!(mgr.list().unwrap().len(), 2);

        mgr.set_active(&a1.id).unwrap();
        assert_eq!(mgr.active().unwrap().unwrap().username, "PlayerOne");

        mgr.remove(&a1.id).unwrap();
        assert_eq!(mgr.active().unwrap().unwrap().username, "PlayerTwo");
    }
}
