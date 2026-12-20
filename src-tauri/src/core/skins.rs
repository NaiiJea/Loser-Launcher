use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::AppState;
use crate::core::auth::AccountType;
use crate::core::instances::validate_safe_filename;
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

const MOJANG_SKINS_URL: &str = "https://api.minecraftservices.com/minecraft/profile/skins";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSkin {
    pub file_name: String,
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplySkinResult {
    pub uploaded: bool,
    pub message: String,
}

pub fn list_skins_in_dir(paths: &AppPaths) -> LauncherResult<Vec<SavedSkin>> {
    let dir = paths.skins_dir();
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut items = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        if !file_name.to_lowercase().ends_with(".png") {
            continue;
        }
        let meta = entry.metadata()?;
        let modified_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let name = file_name
            .trim_end_matches(".png")
            .trim_end_matches(".PNG")
            .to_string();
        items.push(SavedSkin {
            file_name,
            name,
            path: entry.path().to_string_lossy().to_string(),
            size_bytes: meta.len(),
            modified_secs,
        });
    }
    items.sort_by_key(|a| std::cmp::Reverse(a.modified_secs));
    Ok(items)
}

pub fn import_skin_from_path(paths: &AppPaths, src: &Path) -> LauncherResult<SavedSkin> {
    if !src.is_file() {
        return Err(LauncherError::NotFound("Skin PNG not found".into()));
    }
    let file_name = src
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| LauncherError::InvalidInput("Invalid skin file path".into()))?;
    if !file_name.to_lowercase().ends_with(".png") {
        return Err(LauncherError::InvalidInput("Skin must be a .png file".into()));
    }
    validate_safe_filename(&file_name)?;
    let dir = paths.skins_dir();
    std::fs::create_dir_all(&dir)?;
    let dest = dir.join(&file_name);
    std::fs::copy(src, &dest)?;
    let meta = std::fs::metadata(&dest)?;
    let modified_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Ok(SavedSkin {
        name: file_name
            .trim_end_matches(".png")
            .trim_end_matches(".PNG")
            .to_string(),
        file_name,
        path: dest.to_string_lossy().to_string(),
        size_bytes: meta.len(),
        modified_secs,
    })
}

pub fn delete_skin_file(paths: &AppPaths, file_name: &str) -> LauncherResult<()> {
    validate_safe_filename(file_name)?;
    let target = paths.skins_dir().join(file_name);
    if target.exists() {
        std::fs::remove_file(target)?;
    }
    Ok(())
}

#[tauri::command]
pub fn list_saved_skins(state: State<'_, AppState>) -> LauncherResult<Vec<SavedSkin>> {
    list_skins_in_dir(&state.paths)
}

#[tauri::command]
pub async fn import_skin(
    app: AppHandle,
    state: State<'_, AppState>,
    source_path: Option<String>,
) -> LauncherResult<Option<SavedSkin>> {
    let picked_path = match source_path {
        Some(p) if !p.trim().is_empty() => Some(p),
        _ => {
            use tauri_plugin_dialog::DialogExt;
            let picked = tokio::task::spawn_blocking(move || {
                app.dialog()
                    .file()
                    .add_filter("PNG Skin", &["png"])
                    .blocking_pick_file()
            })
            .await
            .map_err(|e| LauncherError::Process(format!("File dialog failed: {e}")))?;
            match picked {
                Some(fp) => {
                    let path = fp.into_path().map_err(|e| {
                        LauncherError::InvalidInput(format!("Invalid selected file path: {e}"))
                    })?;
                    Some(path.to_string_lossy().to_string())
                }
                None => None,
            }
        }
    };

    let Some(path_str) = picked_path else {
        return Ok(None);
    };
    let saved = import_skin_from_path(&state.paths, Path::new(&path_str))?;
    Ok(Some(saved))
}

#[tauri::command]
pub fn delete_skin(state: State<'_, AppState>, file_name: String) -> LauncherResult<()> {
    delete_skin_file(&state.paths, &file_name)
}

#[tauri::command]
pub async fn apply_skin(
    state: State<'_, AppState>,
    skin_path: String,
    variant: String,
) -> LauncherResult<ApplySkinResult> {
    let clean_variant = match variant.trim().to_lowercase().as_str() {
        "slim" => "slim",
        "classic" => "classic",
        _ => return Err(LauncherError::InvalidInput("Variant must be 'classic' or 'slim'".into())),
    };

    let path = Path::new(&skin_path);
    if !path.is_file() {
        return Err(LauncherError::NotFound("Skin PNG not found".into()));
    }
    let bytes = std::fs::read(path)?;

    let session = match state.accounts.resolve_launch_session().await {
        Ok(s) => s,
        Err(_) => {
            return Ok(ApplySkinResult {
                uploaded: false,
                message: "LOCAL PREVIEW".into(),
            })
        }
    };

    if session.account_type != AccountType::Microsoft {
        return Ok(ApplySkinResult {
            uploaded: false,
            message: "LOCAL PREVIEW".into(),
        });
    }

    let file_part = reqwest::multipart::Part::bytes(bytes)
        .file_name("skin.png")
        .mime_str("image/png")
        .map_err(|e| LauncherError::Process(e.to_string()))?;

    let form = reqwest::multipart::Form::new()
        .text("variant", clean_variant.to_string())
        .part("file", file_part);

    let res = state
        .http
        .post(MOJANG_SKINS_URL)
        .bearer_auth(&session.access_token)
        .multipart(form)
        .send()
        .await?;

    if !res.status().is_success() {
        let status = res.status();
        return Err(LauncherError::Auth(format!(
            "Skin upload failed (HTTP {status})"
        )));
    }

    Ok(ApplySkinResult {
        uploaded: true,
        message: "SKIN APPLIED".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn imports_lists_and_deletes_local_skins() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().join("app")).unwrap();
        let src = tmp.path().join("hero.png");
        std::fs::write(&src, b"\x89PNG\r\n\x1a\nfake").unwrap();

        let imported = import_skin_from_path(&paths, &src).unwrap();
        assert_eq!(imported.name, "hero");

        let list = list_skins_in_dir(&paths).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].file_name, "hero.png");

        delete_skin_file(&paths, "hero.png").unwrap();
        assert!(list_skins_in_dir(&paths).unwrap().is_empty());
    }
}
