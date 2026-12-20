use serde::{Deserialize, Serialize};

use crate::error::{LauncherError, LauncherResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BedrockStatus {
    pub available: bool,
    pub com_mojang_path: Option<String>,
}

pub fn build_bedrock_server_uri(name: &str, ip: &str, port: u16) -> String {
    let clean_name = name.trim().replace('|', " ");
    let clean_ip = ip.trim();
    let p = if port == 0 { 19132 } else { port };
    format!(
        "minecraft://?addExternalServer={}|{}:{}",
        urlencoding::encode(&clean_name),
        clean_ip,
        p
    )
}

#[cfg(target_os = "windows")]
pub fn detect_bedrock() -> BedrockStatus {
    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return BedrockStatus {
            available: false,
            com_mojang_path: None,
        };
    };
    let pkg_dir = std::path::PathBuf::from(local_app_data)
        .join("Packages")
        .join("Microsoft.MinecraftUWP_8wekyb3d8bbwe");
    let com_mojang = pkg_dir.join("LocalState").join("games").join("com.mojang");
    if com_mojang.exists() || pkg_dir.exists() {
        BedrockStatus {
            available: true,
            com_mojang_path: Some(com_mojang.to_string_lossy().to_string()),
        }
    } else {
        BedrockStatus {
            available: false,
            com_mojang_path: None,
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn detect_bedrock() -> BedrockStatus {
    BedrockStatus {
        available: false,
        com_mojang_path: None,
    }
}

#[tauri::command]
pub fn get_bedrock_status() -> BedrockStatus {
    detect_bedrock()
}

#[tauri::command]
pub fn launch_bedrock() -> LauncherResult<()> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", "minecraft://"])
            .spawn()?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err(LauncherError::Unsupported(
            "Minecraft for Windows (Bedrock) is only available on Windows.".into(),
        ))
    }
}

#[tauri::command]
pub fn launch_bedrock_server(name: String, ip: String, port: u16) -> LauncherResult<()> {
    let uri = build_bedrock_server_uri(&name, &ip, port);
    if ip.trim().is_empty() {
        return Err(LauncherError::InvalidInput("Server IP required".into()));
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &uri])
            .spawn()?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = uri;
        Err(LauncherError::Unsupported(
            "Minecraft for Windows (Bedrock) is only available on Windows.".into(),
        ))
    }
}

#[tauri::command]
pub fn open_bedrock_folder() -> LauncherResult<()> {
    let status = detect_bedrock();
    let Some(path_str) = status.com_mojang_path else {
        return Err(LauncherError::NotFound("com.mojang folder not found".into()));
    };
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(path_str).spawn()?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path_str;
        Err(LauncherError::Unsupported("Windows only".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_bedrock_external_server_uri() {
        let uri = build_bedrock_server_uri("My Server", "play.example.net", 19132);
        assert_eq!(
            uri,
            "minecraft://?addExternalServer=My%20Server|play.example.net:19132"
        );
        let default_port = build_bedrock_server_uri("Test|Name", "127.0.0.1", 0);
        assert_eq!(
            default_port,
            "minecraft://?addExternalServer=Test%20Name|127.0.0.1:19132"
        );
    }
}
