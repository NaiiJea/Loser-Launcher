mod error;
mod github;
mod installer;
mod models;
mod windows;

use std::path::PathBuf;

use error::InstallerError;
use models::{ExistingInstallInfo, InstallOptions, InstallResult, ReleaseInfo};

#[tauri::command]
async fn fetch_latest_release() -> Result<ReleaseInfo, InstallerError> {
    github::fetch_latest_release_info().await
}

#[tauri::command]
fn get_default_install_dir() -> Result<String, InstallerError> {
    let dir = windows::default_install_dir()?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn check_existing_install(
    install_dir: Option<String>,
) -> Result<ExistingInstallInfo, InstallerError> {
    let dir = match install_dir {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
        _ => windows::default_install_dir()?,
    };
    Ok(windows::check_existing_install_in(&dir))
}

#[tauri::command]
async fn install_launcher(
    app: tauri::AppHandle,
    install_dir: String,
    create_desktop_shortcut: bool,
    create_start_menu_shortcut: bool,
) -> Result<InstallResult, InstallerError> {
    let options = InstallOptions {
        install_dir,
        create_desktop_shortcut,
        create_start_menu_shortcut,
    };
    installer::install_launcher_impl(&app, options).await
}

#[tauri::command]
fn launch_launcher(app: tauri::AppHandle, install_dir: String) -> Result<(), InstallerError> {
    let dir = if install_dir.trim().is_empty() {
        windows::default_install_dir()?
    } else {
        PathBuf::from(install_dir.trim())
    };

    let exe_path = windows::find_launcher_executable(&dir).ok_or_else(|| {
        InstallerError::Launch(format!(
            "Could not find Loser Launcher executable in {}",
            dir.display()
        ))
    })?;

    windows::spawn_detached(&exe_path)?;
    app.exit(0);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            fetch_latest_release,
            get_default_install_dir,
            check_existing_install,
            install_launcher,
            launch_launcher,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Loser Launcher Setup");
}
