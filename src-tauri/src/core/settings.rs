use serde::{Deserialize, Serialize};

use crate::core::paths::AppPaths;
use crate::error::LauncherResult;

pub const DEFAULT_JVM_ARGS: &str =
    "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC";

fn default_color_theme() -> String {
    "ice".to_string()
}

fn default_background_preset() -> String {
    "void".to_string()
}

fn default_background_blur() -> u32 {
    0
}

fn default_background_dim() -> u32 {
    45
}

fn default_ui_style() -> String {
    "modern".to_string()
}

fn default_true() -> bool {
    true
}

pub fn sanitize_color_theme(value: &str) -> String {
    match value.trim().to_lowercase().as_str() {
        "ice" | "emerald" | "crimson" | "amber" | "mono" => value.trim().to_lowercase(),
        _ => default_color_theme(),
    }
}

pub fn sanitize_background_preset(value: &str) -> String {
    match value.trim().to_lowercase().as_str() {
        "void" | "deep-freeze" | "nether" | "end" | "voxel-grid" | "custom" => {
            value.trim().to_lowercase()
        }
        _ => default_background_preset(),
    }
}

pub fn sanitize_ui_style(value: &str) -> String {
    match value.trim().to_lowercase().as_str() {
        "modern" | "pixel" => value.trim().to_lowercase(),
        _ => default_ui_style(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSettings {
    pub default_ram_min_mb: u32,
    pub default_ram_max_mb: u32,
    pub default_jvm_args: String,
    pub server_status_ip: String,
    pub max_concurrent_downloads: usize,
    #[serde(default = "default_color_theme")]
    pub color_theme: String,
    #[serde(default = "default_background_preset")]
    pub background_preset: String,
    #[serde(default)]
    pub custom_background_path: Option<String>,
    #[serde(default = "default_background_blur")]
    pub background_blur: u32,
    #[serde(default = "default_background_dim")]
    pub background_dim: u32,
    #[serde(default = "default_ui_style")]
    pub ui_style: String,
    #[serde(default = "default_true")]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_app_id: Option<String>,
    #[serde(default)]
    pub custom_java_path: Option<String>,
}

impl Default for LauncherSettings {
    fn default() -> Self {
        Self {
            default_ram_min_mb: 2048,
            default_ram_max_mb: 4096,
            default_jvm_args: DEFAULT_JVM_ARGS.to_string(),
            server_status_ip: "mc.hypixel.net".to_string(),
            max_concurrent_downloads: 12,
            color_theme: default_color_theme(),
            background_preset: default_background_preset(),
            custom_background_path: None,
            background_blur: default_background_blur(),
            background_dim: default_background_dim(),
            ui_style: default_ui_style(),
            discord_rpc_enabled: true,
            discord_app_id: None,
            custom_java_path: None,
        }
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
    Ok(parsed)
}

pub fn save_settings(
    paths: &AppPaths,
    settings: &LauncherSettings,
) -> LauncherResult<LauncherSettings> {
    let min_ram = settings.default_ram_min_mb.clamp(512, 32768);
    let sanitized = LauncherSettings {
        default_ram_min_mb: min_ram,
        default_ram_max_mb: settings.default_ram_max_mb.clamp(min_ram, 32768),
        default_jvm_args: settings.default_jvm_args.trim().to_string(),
        server_status_ip: settings.server_status_ip.trim().to_string(),
        max_concurrent_downloads: settings.max_concurrent_downloads.clamp(2, 32),
        color_theme: sanitize_color_theme(&settings.color_theme),
        background_preset: sanitize_background_preset(&settings.background_preset),
        custom_background_path: settings
            .custom_background_path
            .as_ref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        background_blur: settings.background_blur.clamp(0, 24),
        background_dim: settings.background_dim.clamp(20, 85),
        ui_style: sanitize_ui_style(&settings.ui_style),
        discord_rpc_enabled: settings.discord_rpc_enabled,
        discord_app_id: settings
            .discord_app_id
            .as_ref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        custom_java_path: settings
            .custom_java_path
            .as_ref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
    };
    let settings_file = paths.settings_file();
    let tmp = settings_file.with_file_name(format!("settings.{}.tmp", uuid::Uuid::new_v4()));
    let data = serde_json::to_string_pretty(&sanitized)?;
    std::fs::write(&tmp, data)?;
    if let Err(err) = std::fs::rename(&tmp, &settings_file) {
        if settings_file.exists() && std::fs::remove_file(&settings_file).is_ok() {
            if let Err(retry_err) = std::fs::rename(&tmp, &settings_file) {
                let _ = std::fs::remove_file(&tmp);
                return Err(retry_err.into());
            }
        } else {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.into());
        }
    }
    Ok(sanitized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn sanitizes_theme_fields_and_clamps_sliders() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let saved = save_settings(
            &paths,
            &LauncherSettings {
                color_theme: "INVALID".into(),
                background_preset: "not-a-preset".into(),
                custom_background_path: Some("   ".into()),
                background_blur: 99,
                background_dim: 5,
                ui_style: "PIXEL".into(),
                ..LauncherSettings::default()
            },
        )
        .unwrap();

        assert_eq!(saved.color_theme, "ice");
        assert_eq!(saved.background_preset, "void");
        assert_eq!(saved.custom_background_path, None);
        assert_eq!(saved.background_blur, 24);
        assert_eq!(saved.background_dim, 20);
        assert_eq!(saved.ui_style, "pixel");
    }

    #[test]
    fn deserializes_legacy_settings_json_with_theme_defaults() {
        let legacy = r#"{
            "defaultRamMinMb": 1024,
            "defaultRamMaxMb": 4096,
            "defaultJvmArgs": "-XX:+UseG1GC",
            "serverStatusIp": "mc.hypixel.net",
            "maxConcurrentDownloads": 8
        }"#;
        let parsed: LauncherSettings = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.color_theme, "ice");
        assert_eq!(parsed.background_preset, "void");
        assert_eq!(parsed.custom_background_path, None);
        assert_eq!(parsed.background_blur, 0);
        assert_eq!(parsed.background_dim, 45);
        assert_eq!(parsed.ui_style, "modern");
    }
}
