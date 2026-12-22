use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::error::InstallerError;
use crate::models::ExistingInstallInfo;

const APP_DISPLAY_NAME: &str = "Loser Launcher";
const APP_PUBLISHER: &str = "NaiiJea";
const VERSION_MARKER_FILE: &str = ".loser-launcher-version";
const UNINSTALL_REG_SUBKEY: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Loser Launcher";

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

/// Returns `%LocalAppData%\Programs\Loser Launcher`.
pub fn default_install_dir() -> Result<PathBuf, InstallerError> {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return Ok(PathBuf::from(local_app_data)
                .join("Programs")
                .join(APP_DISPLAY_NAME));
        }
    }

    if let Ok(user_profile) = std::env::var("USERPROFILE") {
        if !user_profile.trim().is_empty() {
            return Ok(PathBuf::from(user_profile)
                .join("AppData")
                .join("Local")
                .join("Programs")
                .join(APP_DISPLAY_NAME));
        }
    }

    Err(InstallerError::InvalidPath(
        "Could not resolve %LocalAppData% directory".to_string(),
    ))
}

/// Checks whether Loser Launcher is already installed in `install_dir`.
pub fn check_existing_install_in(install_dir: &Path) -> ExistingInstallInfo {
    let exe_path = find_launcher_executable(install_dir);
    let installed = exe_path.is_some();
    let version = if installed {
        read_installed_version(install_dir)
    } else {
        None
    };

    ExistingInstallInfo {
        installed,
        install_dir: install_dir.to_string_lossy().to_string(),
        exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
        version,
    }
}

/// Locates the main launcher executable inside `install_dir`.
pub fn find_launcher_executable(install_dir: &Path) -> Option<PathBuf> {
    if !install_dir.exists() {
        return None;
    }

    let preferred_names = [
        "loser-launcher.exe",
        "Loser Launcher.exe",
        "LoserLauncher.exe",
    ];

    for name in preferred_names {
        let candidate = install_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    // Fallback: inspect top-level `.exe` files, ignoring uninstallers.
    let entries = std::fs::read_dir(install_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lower = file_name.to_ascii_lowercase();
        if lower.ends_with(".exe")
            && !lower.starts_with("unins")
            && !lower.contains("uninstall")
            && !lower.contains("setup")
        {
            return Some(path);
        }
    }

    None
}

pub fn write_version_marker(install_dir: &Path, version: &str) {
    let marker = install_dir.join(VERSION_MARKER_FILE);
    let _ = std::fs::write(marker, version.trim());
}

pub fn read_installed_version(install_dir: &Path) -> Option<String> {
    // 1. Prefer registry DisplayVersion when InstallLocation matches (or as primary Windows source).
    if let Some(reg_version) = read_registry_version(install_dir) {
        return Some(reg_version);
    }

    // 2. Fallback to local version marker written by this bootstrapper.
    let marker = install_dir.join(VERSION_MARKER_FILE);
    if let Ok(content) = std::fs::read_to_string(marker) {
        let trimmed = content.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }

    None
}

#[cfg(windows)]
fn read_registry_version(install_dir: &Path) -> Option<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu.open_subkey(UNINSTALL_REG_SUBKEY).ok()?;

    if let Ok(location) = key.get_value::<String, _>("InstallLocation") {
        let reg_norm = location.trim().trim_end_matches(['\\', '/']).to_ascii_lowercase();
        let dir_norm = install_dir
            .to_string_lossy()
            .trim()
            .trim_end_matches(['\\', '/'])
            .to_ascii_lowercase();
        if !reg_norm.is_empty() && reg_norm != dir_norm {
            return None;
        }
    }

    key.get_value::<String, _>("DisplayVersion")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

#[cfg(not(windows))]
fn read_registry_version(_install_dir: &Path) -> Option<String> {
    None
}

/// Creates Windows `.lnk` shortcuts for Desktop and/or Start Menu.
pub fn create_shortcuts(
    install_dir: &Path,
    exe_path: &Path,
    create_desktop: bool,
    create_start_menu: bool,
) -> Result<(), InstallerError> {
    if !create_desktop && !create_start_menu {
        return Ok(());
    }

    #[cfg(windows)]
    {
        if create_desktop {
            create_desktop_shortcut(exe_path, install_dir)?;
        }

        if create_start_menu {
            let app_data = std::env::var("APPDATA").map_err(|_| {
                InstallerError::Shortcut("Could not resolve %APPDATA% directory".to_string())
            })?;
            let start_menu_dir = PathBuf::from(app_data)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs")
                .join(APP_DISPLAY_NAME);
            std::fs::create_dir_all(&start_menu_dir)?;

            let shortcut_path = start_menu_dir.join(format!("{APP_DISPLAY_NAME}.lnk"));
            create_lnk_via_powershell(&shortcut_path, exe_path, install_dir)?;
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (install_dir, exe_path);
        Ok(())
    }
}

#[cfg(windows)]
fn create_desktop_shortcut(exe_path: &Path, working_dir: &Path) -> Result<(), InstallerError> {
    let target = ps_single_quote(&path_to_clean_str(exe_path)?);
    let workdir = ps_single_quote(&path_to_clean_str(working_dir)?);
    let desc = ps_single_quote(APP_DISPLAY_NAME);

    let script = format!(
        "$ErrorActionPreference = 'Stop'; \
         $desktop = [Environment]::GetFolderPath('Desktop'); \
         $lnk = Join-Path $desktop '{APP_DISPLAY_NAME}.lnk'; \
         $ws = New-Object -ComObject WScript.Shell; \
         $sc = $ws.CreateShortcut($lnk); \
         $sc.TargetPath = {target}; \
         $sc.WorkingDirectory = {workdir}; \
         $sc.IconLocation = {target}; \
         $sc.Description = {desc}; \
         $sc.Save()"
    );

    run_hidden_powershell(&script).map_err(InstallerError::Shortcut)
}

#[cfg(windows)]
fn create_lnk_via_powershell(
    shortcut_path: &Path,
    exe_path: &Path,
    working_dir: &Path,
) -> Result<(), InstallerError> {
    let lnk = ps_single_quote(&path_to_clean_str(shortcut_path)?);
    let target = ps_single_quote(&path_to_clean_str(exe_path)?);
    let workdir = ps_single_quote(&path_to_clean_str(working_dir)?);
    let desc = ps_single_quote(APP_DISPLAY_NAME);

    let script = format!(
        "$ErrorActionPreference = 'Stop'; \
         $ws = New-Object -ComObject WScript.Shell; \
         $sc = $ws.CreateShortcut({lnk}); \
         $sc.TargetPath = {target}; \
         $sc.WorkingDirectory = {workdir}; \
         $sc.IconLocation = {target}; \
         $sc.Description = {desc}; \
         $sc.Save()"
    );

    run_hidden_powershell(&script).map_err(InstallerError::Shortcut)
}

#[cfg(windows)]
fn run_hidden_powershell(script: &str) -> Result<(), String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke powershell.exe: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("PowerShell exited with status {}", output.status)
        } else {
            stderr
        });
    }

    Ok(())
}

#[cfg(windows)]
fn path_to_clean_str(path: &Path) -> Result<String, InstallerError> {
    let s = path.to_string_lossy().to_string();
    if s.contains('\0') {
        return Err(InstallerError::InvalidPath(
            "Path contains NUL byte".to_string(),
        ));
    }
    Ok(s)
}

#[cfg(windows)]
fn ps_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

/// Writes the current-user Uninstall entry in HKCU.
pub fn register_uninstall_entry(
    install_dir: &Path,
    exe_path: &Path,
    version: &str,
) -> Result<(), InstallerError> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(UNINSTALL_REG_SUBKEY)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;

        let clean_version = version.trim().trim_start_matches('v');
        let install_dir_str = install_dir.to_string_lossy().to_string();
        let exe_path_str = exe_path.to_string_lossy().to_string();

        // Prefer NSIS-generated uninstaller if present; otherwise provide a clean self-contained removal command.
        let nsis_uninstaller = install_dir.join("uninstall.exe");
        let uninstall_string = if nsis_uninstaller.is_file() {
            format!("\"{}\"", nsis_uninstaller.to_string_lossy())
        } else {
            let escaped_dir = ps_single_quote(&install_dir_str);
            let escaped_key = ps_single_quote(&format!("HKCU:\\{UNINSTALL_REG_SUBKEY}"));
            format!(
                "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"Remove-Item -LiteralPath {escaped_dir} -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Loser Launcher.lnk') -Force -ErrorAction SilentlyContinue; Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\Loser Launcher') -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item -Path {escaped_key} -Force -ErrorAction SilentlyContinue\""
            )
        };

        key.set_value("DisplayName", &APP_DISPLAY_NAME)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("DisplayVersion", &clean_version)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("InstallLocation", &install_dir_str)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("DisplayIcon", &exe_path_str)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("Publisher", &APP_PUBLISHER)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("UninstallString", &uninstall_string)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("NoModify", &1u32)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;
        key.set_value("NoRepair", &1u32)
            .map_err(|e| InstallerError::Registry(e.to_string()))?;

        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (install_dir, exe_path, version);
        Ok(())
    }
}

/// Spawns the installed launcher process completely detached from the bootstrapper.
pub fn spawn_detached(exe_path: &Path) -> Result<(), InstallerError> {
    if !exe_path.is_file() {
        return Err(InstallerError::Launch(format!(
            "Executable not found at {}",
            exe_path.display()
        )));
    }

    let mut cmd = Command::new(exe_path);
    if let Some(parent) = exe_path.parent() {
        cmd.current_dir(parent);
    }

    #[cfg(windows)]
    {
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }

    cmd.spawn()
        .map_err(|e| InstallerError::Launch(format!("Failed to start {}: {e}", exe_path.display())))?;

    Ok(())
}
