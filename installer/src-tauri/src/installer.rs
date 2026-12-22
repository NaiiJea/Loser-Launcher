use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

use futures::StreamExt;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use uuid::Uuid;

use crate::error::InstallerError;
use crate::github::{build_http_client, fetch_latest_release_info};
use crate::models::{InstallOptions, InstallResult, ProgressEvent, PROGRESS_EVENT};
use crate::windows::{
    create_shortcuts, find_launcher_executable, has_nsis_uninstaller, register_uninstall_entry,
    validate_install_dir, write_version_marker,
};

struct TempFileGuard {
    path: PathBuf,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(path: PathBuf) -> Self {
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn emit_progress(app: &AppHandle, stage: &str, percent: f64, message: impl Into<String>) {
    let clamped = percent.clamp(0.0, 100.0);
    let rounded = (clamped * 10.0).round() / 10.0;
    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressEvent {
            stage: stage.to_string(),
            percent: rounded,
            message: message.into(),
        },
    );
}

pub async fn install_launcher_impl(
    app: &AppHandle,
    options: InstallOptions,
) -> Result<InstallResult, InstallerError> {
    let install_dir_trimmed = options.install_dir.trim();
    if install_dir_trimmed.is_empty() {
        return Err(InstallerError::InvalidPath(
            "Install directory cannot be empty".to_string(),
        ));
    }
    let install_dir = PathBuf::from(install_dir_trimmed);
    validate_install_dir(&install_dir)?;
    ensure_existing_launcher_not_locked(&install_dir)?;

    emit_progress(app, "downloading", 0.0, "Fetching latest release info...");
    let release = fetch_latest_release_info().await?;

    let client = build_http_client()?;

    // Prepare temp file in %TEMP% with automatic cleanup on drop.
    let safe_asset_name: String = release
        .asset_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let temp_path = std::env::temp_dir().join(format!(
        "loser-launcher-{}-{safe_asset_name}",
        Uuid::new_v4()
    ));
    let temp_guard = TempFileGuard::new(temp_path);

    // 1. Stream download to %TEMP% with byte-progress events.
    download_asset(
        app,
        &client,
        &release.asset_url,
        &release.asset_name,
        release.asset_size,
        temp_guard.path(),
    )
    .await?;

    // 2. Verify SHA-256 checksum if the release provides one.
    if let Some(sha256_url) = &release.sha256_url {
        emit_progress(app, "verifying", 72.0, "Verifying SHA-256 integrity...");
        verify_checksum(&client, sha256_url, &release.asset_name, temp_guard.path()).await?;
        emit_progress(app, "verifying", 80.0, "Integrity verified.");
    }

    // 3. Install cleanly into install_dir.
    emit_progress(app, "installing", 82.0, "Installing Loser Launcher...");
    ensure_existing_launcher_not_locked(&install_dir)?;

    let lower_name = release.asset_name.to_ascii_lowercase();
    if lower_name.ends_with(".zip") {
        let archive_path = temp_guard.path().to_path_buf();
        let target_dir = install_dir.clone();
        tokio::task::spawn_blocking(move || extract_zip_safely(&archive_path, &target_dir))
            .await
            .map_err(|e| InstallerError::Archive(format!("Extraction task failed: {e}")))??;
    } else if lower_name.ends_with(".exe") {
        fs::create_dir_all(&install_dir)?;
        let installer_path = temp_guard.path().to_path_buf();
        let target_dir = install_dir.clone();
        let asset_name = release.asset_name.clone();
        tokio::task::spawn_blocking(move || {
            install_exe_asset(&installer_path, &target_dir, &asset_name)
        })
        .await
        .map_err(|e| InstallerError::Install(format!("Installer task failed: {e}")))??;
    } else {
        return Err(InstallerError::NoCompatibleAsset(release.asset_name));
    }

    let exe_path = find_launcher_executable(&install_dir).ok_or_else(|| {
        InstallerError::Install(format!(
            "Installation finished, but launcher executable was not found in {}",
            install_dir.display()
        ))
    })?;

    // 4. Create Windows shortcuts and write HKCU Uninstall registration.
    emit_progress(app, "installing", 92.0, "Creating shortcuts...");
    create_shortcuts(
        &install_dir,
        &exe_path,
        options.create_desktop_shortcut,
        options.create_start_menu_shortcut,
    )?;

    emit_progress(app, "installing", 96.0, "Registering installation...");
    let clean_version = release.tag.trim().trim_start_matches('v').to_string();
    if !has_nsis_uninstaller(&install_dir) {
        write_version_marker(&install_dir, &clean_version);
        register_uninstall_entry(&install_dir, &exe_path, &clean_version)?;
    }

    // Explicitly clean up the downloaded temp file before signaling completion.
    drop(temp_guard);

    emit_progress(
        app,
        "complete",
        100.0,
        format!("Loser Launcher {} installed successfully.", release.tag),
    );

    Ok(InstallResult {
        install_dir: install_dir.to_string_lossy().to_string(),
        exe_path: exe_path.to_string_lossy().to_string(),
        version: clean_version,
    })
}

async fn download_asset(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    asset_name: &str,
    expected_size: u64,
    dest_path: &Path,
) -> Result<(), InstallerError> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| InstallerError::Network(format!("Download failed: {e}")))?;

    if !response.status().is_success() {
        return Err(InstallerError::Network(format!(
            "Download returned HTTP {}",
            response.status().as_u16()
        )));
    }

    let total_bytes = response.content_length().unwrap_or(expected_size);
    let mut file = tokio::fs::File::create(dest_path).await?;
    let mut stream = response.bytes_stream();

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_percent: f64 = -1.0;

    emit_progress(
        app,
        "downloading",
        0.0,
        format!("Downloading {asset_name}..."),
    );

    while let Some(chunk_res) = stream.next().await {
        let chunk =
            chunk_res.map_err(|e| InstallerError::Network(format!("Stream interrupted: {e}")))?;
        file.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;

        let pct = if total_bytes > 0 {
            (downloaded as f64 / total_bytes as f64) * 70.0
        } else {
            35.0
        };

        let should_emit =
            last_emit.elapsed() >= Duration::from_millis(80) || (pct - last_percent).abs() >= 1.0;
        if should_emit {
            let msg = if total_bytes > 0 {
                format!(
                    "Downloading {asset_name} ({:.1} / {:.1} MB)",
                    downloaded as f64 / 1_048_576.0,
                    total_bytes as f64 / 1_048_576.0
                )
            } else {
                format!(
                    "Downloading {asset_name} ({:.1} MB)",
                    downloaded as f64 / 1_048_576.0
                )
            };
            emit_progress(app, "downloading", pct, msg);
            last_emit = Instant::now();
            last_percent = pct;
        }
    }

    file.flush().await?;
    emit_progress(
        app,
        "downloading",
        70.0,
        format!("Downloaded {asset_name}."),
    );
    Ok(())
}

async fn verify_checksum(
    client: &reqwest::Client,
    sha256_url: &str,
    asset_name: &str,
    file_path: &Path,
) -> Result<(), InstallerError> {
    let response = client
        .get(sha256_url)
        .send()
        .await
        .map_err(|e| InstallerError::Network(format!("Failed to download checksum: {e}")))?;

    if !response.status().is_success() {
        return Err(InstallerError::InvalidChecksum(format!(
            "Checksum URL returned HTTP {}",
            response.status().as_u16()
        )));
    }

    let body = response
        .text()
        .await
        .map_err(|e| InstallerError::InvalidChecksum(format!("Failed to read checksum: {e}")))?;

    let expected = parse_expected_sha256(&body, asset_name).ok_or_else(|| {
        InstallerError::InvalidChecksum(format!("No valid SHA-256 digest found for {asset_name}"))
    })?;

    let path_owned = file_path.to_path_buf();
    let actual = tokio::task::spawn_blocking(move || compute_file_sha256(&path_owned))
        .await
        .map_err(|e| InstallerError::InvalidChecksum(format!("Hashing task failed: {e}")))??;

    if !actual.eq_ignore_ascii_case(&expected) {
        return Err(InstallerError::ChecksumMismatch { expected, actual });
    }

    Ok(())
}

fn parse_expected_sha256(content: &str, asset_name: &str) -> Option<String> {
    let target_lower = asset_name.to_ascii_lowercase();

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }

        let mut parts = line.split_whitespace();
        let Some(first) = parts.next() else {
            continue;
        };
        if !is_hex_sha256(first) {
            continue;
        }

        if let Some(rest) = parts.next() {
            let file_token = rest.trim_start_matches('*').to_ascii_lowercase();
            if file_token == target_lower
                || file_token.ends_with(&format!("/{target_lower}"))
                || file_token.ends_with(&format!("\\{target_lower}"))
            {
                return Some(first.to_ascii_lowercase());
            }
        } else {
            // Single-hash file format.
            return Some(first.to_ascii_lowercase());
        }
    }

    None
}

fn is_hex_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn compute_file_sha256(path: &Path) -> Result<String, InstallerError> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];

    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }

    Ok(hex::encode(hasher.finalize()))
}

/// Ensures an existing launcher executable in `install_dir` is not currently running or locked.
fn ensure_existing_launcher_not_locked(install_dir: &Path) -> Result<(), InstallerError> {
    let Some(existing_exe) = find_launcher_executable(install_dir) else {
        return Ok(());
    };

    if let Err(err) = fs::OpenOptions::new().write(true).open(&existing_exe) {
        let is_locked = err.kind() == io::ErrorKind::PermissionDenied
            || err.raw_os_error() == Some(32)
            || err.raw_os_error() == Some(33);
        if is_locked {
            return Err(InstallerError::Install(format!(
                "Loser Launcher is currently running or locked ({}). Please close it and try again.",
                existing_exe.display()
            )));
        }
        return Err(InstallerError::Install(format!(
            "Cannot overwrite existing executable {}: {err}",
            existing_exe.display()
        )));
    }

    Ok(())
}

/// Safely extracts a `.zip` archive into a staging directory, guarding against zip-slip
/// path traversal, then atomically swaps it into `dest_dir`.
fn extract_zip_safely(archive_path: &Path, dest_dir: &Path) -> Result<(), InstallerError> {
    let file = File::open(archive_path)?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| InstallerError::Archive(format!("Invalid zip archive: {e}")))?;

    let parent_dir = dest_dir.parent().ok_or_else(|| {
        InstallerError::InvalidPath(format!(
            "Install directory must have a parent directory: {}",
            dest_dir.display()
        ))
    })?;
    fs::create_dir_all(parent_dir)?;

    let staging_dir = parent_dir.join(format!(".loser-launcher-staging-{}", Uuid::new_v4()));
    fs::create_dir_all(&staging_dir)?;
    let staging_guard = TempDirGuard::new(staging_dir);

    let canonical_staging = fs::canonicalize(staging_guard.path())?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| InstallerError::Archive(format!("Failed reading zip entry: {e}")))?;

        let entry_name = entry
            .name()
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| "<invalid entry name>".to_string());

        let enclosed = entry.enclosed_name().ok_or_else(|| {
            InstallerError::Archive(format!(
                "Refused unsafe archive path (zip-slip): {entry_name}"
            ))
        })?;

        // Extra defense-in-depth check on path components.
        for component in enclosed.components() {
            match component {
                Component::Normal(_) => {}
                _ => {
                    return Err(InstallerError::Archive(format!(
                        "Refused unsafe archive component in: {entry_name}"
                    )));
                }
            }
        }

        let out_path = canonical_staging.join(enclosed);
        if !out_path.starts_with(&canonical_staging) {
            return Err(InstallerError::Archive(format!(
                "Archive entry escapes target directory: {entry_name}"
            )));
        }

        if entry.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out_file = File::create(&out_path)?;
            io::copy(&mut entry, &mut out_file)?;
        }
    }

    // Swap staged directory into dest_dir with rollback on failure.
    if dest_dir.exists() {
        let backup_dir = parent_dir.join(format!(".loser-launcher-backup-{}", Uuid::new_v4()));
        fs::rename(dest_dir, &backup_dir).map_err(|e| {
            InstallerError::Install(format!(
                "Could not replace existing installation in {} (ensure Loser Launcher is closed): {e}",
                dest_dir.display()
            ))
        })?;

        if let Err(e) = fs::rename(staging_guard.path(), dest_dir) {
            let _ = fs::rename(&backup_dir, dest_dir);
            return Err(InstallerError::Install(format!(
                "Failed to move extracted files into {}: {e}",
                dest_dir.display()
            )));
        }

        let _ = fs::remove_dir_all(&backup_dir);
    } else {
        fs::rename(staging_guard.path(), dest_dir)?;
    }

    Ok(())
}

/// Installs a Windows `.exe` asset: runs NSIS silent install (`/S /D=<installDir>`)
/// if the binary is an NSIS installer, or places it cleanly in `install_dir` if standalone.
fn install_exe_asset(
    exe_path: &Path,
    install_dir: &Path,
    asset_name: &str,
) -> Result<(), InstallerError> {
    if is_nsis_installer(exe_path, asset_name) {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;

            let install_dir_str = install_dir
                .to_string_lossy()
                .trim_end_matches(['\\', '/'])
                .to_string();

            // NSIS requires `/D=<path>` to be the final argument and strictly unquoted.
            let status = std::process::Command::new(exe_path)
                .arg("/S")
                .raw_arg(format!("/D={install_dir_str}"))
                .status()
                .map_err(|e| {
                    InstallerError::Install(format!("Failed to execute NSIS installer: {e}"))
                })?;

            if !status.success() {
                return Err(InstallerError::Install(format!(
                    "NSIS installer exited with status {status}"
                )));
            }
            return Ok(());
        }

        #[cfg(not(windows))]
        {
            return Err(InstallerError::Install(
                "NSIS installers can only run on Windows".to_string(),
            ));
        }
    }

    // Standalone executable: write to a temporary file in install_dir, then atomically rename into place.
    let target_exe = install_dir.join("loser-launcher.exe");
    let tmp_exe = install_dir.join(format!("loser-launcher.{}.tmp", Uuid::new_v4()));
    let _tmp_guard = TempFileGuard::new(tmp_exe.clone());
    fs::copy(exe_path, &tmp_exe)?;
    fs::rename(&tmp_exe, &target_exe).map_err(|e| {
        InstallerError::Install(format!(
            "Failed to replace {} (ensure Loser Launcher is closed): {e}",
            target_exe.display()
        ))
    })?;
    Ok(())
}

fn is_nsis_installer(exe_path: &Path, asset_name: &str) -> bool {
    let lower = asset_name.to_ascii_lowercase();
    if lower.contains("setup") || lower.contains("installer") || lower.contains("nsis") {
        return true;
    }

    // Inspect binary header for the NSIS "NullsoftInst" marker.
    if let Ok(mut file) = File::open(exe_path) {
        let mut buf = vec![0u8; 256 * 1024];
        if let Ok(n) = file.read(&mut buf) {
            let needle = b"NullsoftInst";
            if buf[..n].windows(needle.len()).any(|w| w == needle) {
                return true;
            }
        }
    }

    false
}
