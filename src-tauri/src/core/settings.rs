use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::core::paths::AppPaths;
use crate::error::LauncherResult;

pub const DEFAULT_JVM_ARGS: &str =
    "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC";

fn default_ram_min_mb() -> u32 {
    2048
}

fn default_ram_max_mb() -> u32 {
    4096
}

fn default_jvm_args() -> String {
    DEFAULT_JVM_ARGS.to_string()
}

fn default_max_concurrent_downloads() -> usize {
    12
}

fn default_discord_rpc_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSettings {
    #[serde(default = "default_ram_min_mb")]
    pub default_ram_min_mb: u32,
    #[serde(default = "default_ram_max_mb")]
    pub default_ram_max_mb: u32,
    #[serde(default = "default_jvm_args")]
    pub default_jvm_args: String,
    #[serde(default = "default_max_concurrent_downloads")]
    pub max_concurrent_downloads: usize,
    #[serde(default)]
    pub java_path_override: Option<String>,
    #[serde(default = "default_discord_rpc_enabled")]
    pub discord_rpc_enabled: bool,
}

impl Default for LauncherSettings {
    fn default() -> Self {
        Self {
            default_ram_min_mb: default_ram_min_mb(),
            default_ram_max_mb: default_ram_max_mb(),
            default_jvm_args: default_jvm_args(),
            max_concurrent_downloads: default_max_concurrent_downloads(),
            java_path_override: None,
            discord_rpc_enabled: default_discord_rpc_enabled(),
        }
    }
}

pub fn sanitize_settings(settings: &LauncherSettings) -> LauncherSettings {
    let min_ram = settings.default_ram_min_mb.clamp(512, 32768);
    LauncherSettings {
        default_ram_min_mb: min_ram,
        default_ram_max_mb: settings.default_ram_max_mb.clamp(min_ram, 32768),
        default_jvm_args: settings.default_jvm_args.trim().to_string(),
        max_concurrent_downloads: settings.max_concurrent_downloads.clamp(2, 32),
        java_path_override: settings
            .java_path_override
            .as_ref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        discord_rpc_enabled: settings.discord_rpc_enabled,
    }
}

pub fn load_settings(paths: &AppPaths) -> LauncherResult<LauncherSettings> {
    let file = paths.settings_file();
    if !file.exists() {
        return Ok(LauncherSettings::default());
    }
    let raw = std::fs::read_to_string(file)?;
    if raw.trim().is_empty() {
        return Ok(LauncherSettings::default());
    }
    let parsed: LauncherSettings = serde_json::from_str(&raw)?;
    Ok(sanitize_settings(&parsed))
}

pub fn save_settings(
    paths: &AppPaths,
    settings: &LauncherSettings,
) -> LauncherResult<LauncherSettings> {
    let sanitized = sanitize_settings(settings);
    let target = paths.settings_file();
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut tmp_name = target.file_name().unwrap_or_default().to_os_string();
    tmp_name.push(format!(".{}.tmp", Uuid::new_v4()));
    let tmp = target.with_file_name(tmp_name);
    let data = serde_json::to_string_pretty(&sanitized)?;
    if let Err(err) = std::fs::write(&tmp, data) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.into());
    }
    if let Err(err) = std::fs::rename(&tmp, &target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err.into());
    }
    Ok(sanitized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn sanitizes_bounds_and_java_override() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let saved = save_settings(
            &paths,
            &LauncherSettings {
                default_ram_min_mb: 128,
                default_ram_max_mb: 64,
                default_jvm_args: "  -XX:+UseG1GC  ".into(),
                max_concurrent_downloads: 99,
                java_path_override: Some("   ".into()),
                discord_rpc_enabled: false,
            },
        )
        .unwrap();

        assert_eq!(saved.default_ram_min_mb, 512);
        assert_eq!(saved.default_ram_max_mb, 512);
        assert_eq!(saved.default_jvm_args, "-XX:+UseG1GC");
        assert_eq!(saved.max_concurrent_downloads, 32);
        assert_eq!(saved.java_path_override, None);
        assert!(!saved.discord_rpc_enabled);

        let with_override = save_settings(
            &paths,
            &LauncherSettings {
                java_path_override: Some("  /usr/bin/java  ".into()),
                ..saved
            },
        )
        .unwrap();
        assert_eq!(
            with_override.java_path_override,
            Some("/usr/bin/java".to_string())
        );
    }

    #[test]
    fn deserializes_legacy_settings_ignoring_removed_fields() {
        let legacy = r#"{
            "defaultRamMinMb": 1024,
            "defaultRamMaxMb": 4096,
            "defaultJvmArgs": "-XX:+UseG1GC",
            "serverStatusIp": "mc.hypixel.net",
            "maxConcurrentDownloads": 8,
            "colorTheme": "ice",
            "uiStyle": "pixel",
            "discordRpcEnabled": true,
            "setupComplete": true
        }"#;
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        std::fs::write(paths.settings_file(), legacy).unwrap();

        let loaded = load_settings(&paths).unwrap();
        assert_eq!(loaded.default_ram_min_mb, 1024);
        assert_eq!(loaded.default_ram_max_mb, 4096);
        assert_eq!(loaded.default_jvm_args, "-XX:+UseG1GC");
        assert_eq!(loaded.max_concurrent_downloads, 8);
        assert_eq!(loaded.java_path_override, None);
        assert!(loaded.discord_rpc_enabled);
    }

    #[test]
    fn empty_settings_file_falls_back_to_defaults() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        std::fs::write(paths.settings_file(), "   \n  ").unwrap();

        let loaded = load_settings(&paths).unwrap();
        assert_eq!(loaded.default_ram_min_mb, 2048);
        assert_eq!(loaded.default_ram_max_mb, 4096);
        assert_eq!(loaded.max_concurrent_downloads, 12);
        assert_eq!(loaded.java_path_override, None);
        assert!(loaded.discord_rpc_enabled);
    }
}
