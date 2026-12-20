use std::borrow::Cow;
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::AppState;
use crate::core::instances::Instance;
use crate::error::{LauncherError, LauncherResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotItem {
    pub path: String,
    pub file_name: String,
    pub instance_id: String,
    pub instance_name: String,
    pub timestamp_secs: u64,
    pub size_bytes: u64,
}

pub fn scan_screenshots(instances: &[Instance]) -> Vec<ScreenshotItem> {
    let mut items: Vec<(std::time::SystemTime, ScreenshotItem)> = Vec::new();
    for inst in instances {
        let shots_dir = Path::new(&inst.game_dir).join("screenshots");
        let Ok(entries) = std::fs::read_dir(shots_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_file() {
                continue;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            if !file_name.to_lowercase().ends_with(".png") {
                continue;
            }
            let meta = entry.metadata().ok();
            let modified = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .unwrap_or(UNIX_EPOCH);
            let timestamp_secs = modified
                .duration_since(UNIX_EPOCH)
                .ok()
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let size_bytes = meta.map(|m| m.len()).unwrap_or(0);
            items.push((
                modified,
                ScreenshotItem {
                    path: entry.path().to_string_lossy().to_string(),
                    file_name,
                    instance_id: inst.id.clone(),
                    instance_name: inst.name.clone(),
                    timestamp_secs,
                    size_bytes,
                },
            ));
        }
    }
    items.sort_by_key(|a| std::cmp::Reverse(a.0));
    items.into_iter().map(|(_, item)| item).collect()
}

#[tauri::command]
pub fn list_screenshots(state: State<'_, AppState>) -> LauncherResult<Vec<ScreenshotItem>> {
    let instances = state.instances.list()?;
    Ok(scan_screenshots(&instances))
}

#[tauri::command]
pub fn copy_screenshot_to_clipboard(path: String) -> LauncherResult<()> {
    let file = std::fs::File::open(&path)?;
    let mut decoder = png::Decoder::new(file);
    decoder.set_transformations(
        png::Transformations::EXPAND | png::Transformations::STRIP_16,
    );
    let mut reader = decoder
        .read_info()
        .map_err(|e| LauncherError::Process(format!("Failed to decode PNG: {e}")))?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader
        .next_frame(&mut buf)
        .map_err(|e| LauncherError::Process(format!("Failed to read PNG frame: {e}")))?;
    let raw = &buf[..info.buffer_size()];

    let rgba: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => raw.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in raw.as_chunks::<3>().0 {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in raw.as_chunks::<2>().0 {
                out.extend_from_slice(&[chunk[0], chunk[0], chunk[0], chunk[1]]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for &g in raw {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        other => {
            return Err(LauncherError::Process(format!(
                "Unsupported PNG color type: {other:?}"
            )))
        }
    };

    static CLIPBOARD: std::sync::OnceLock<std::sync::Mutex<Option<arboard::Clipboard>>> =
        std::sync::OnceLock::new();
    let mutex = CLIPBOARD.get_or_init(|| std::sync::Mutex::new(None));
    let mut guard = mutex
        .lock()
        .map_err(|_| LauncherError::Process("Clipboard lock poisoned".into()))?;
    if guard.is_none() {
        *guard = Some(
            arboard::Clipboard::new().map_err(|e| LauncherError::Process(e.to_string()))?,
        );
    }
    if let Some(clipboard) = guard.as_mut() {
        clipboard
            .set_image(arboard::ImageData {
                width: info.width as usize,
                height: info.height as usize,
                bytes: Cow::Owned(rgba),
            })
            .map_err(|e| LauncherError::Process(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn reveal_screenshot(path: String) -> LauncherResult<()> {
    let target = Path::new(&path);
    if !target.is_file() {
        return Err(LauncherError::NotFound("Screenshot not found".into()));
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let canonical = std::fs::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
        let raw_path = canonical.to_string_lossy();
        let clean_path = raw_path.strip_prefix(r"\\?\").unwrap_or(&raw_path);
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{clean_path}\""))
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        let parent = target.parent().unwrap_or(target);
        std::process::Command::new("xdg-open").arg(parent).spawn()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::loaders::ModLoaderKind;
    use tempfile::tempdir;

    #[test]
    fn scans_and_sorts_screenshots_newest_first() {
        let tmp = tempdir().unwrap();
        let dir_a = tmp.path().join("inst_a");
        let dir_b = tmp.path().join("inst_b");
        std::fs::create_dir_all(dir_a.join("screenshots")).unwrap();
        std::fs::create_dir_all(dir_b.join("screenshots")).unwrap();

        std::fs::write(dir_a.join("screenshots/old.png"), b"png1").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(dir_b.join("screenshots/new.png"), b"png2").unwrap();
        std::fs::write(dir_b.join("screenshots/ignore.txt"), b"txt").unwrap();

        let mk = |id: &str, name: &str, dir: &Path| Instance {
            id: id.into(),
            name: name.into(),
            mc_version: "1.21.4".into(),
            loader: ModLoaderKind::Fabric,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 4096,
            jvm_args: String::new(),
            game_dir: dir.to_string_lossy().to_string(),
            width: None,
            height: None,
            last_played: None,
            created_at: String::new(),
            mod_count: 0,
            signature_pack_id: None,
            total_playtime_secs: 0,
        };

        let found = scan_screenshots(&[mk("a", "Alpha", &dir_a), mk("b", "Beta", &dir_b)]);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].file_name, "new.png");
        assert_eq!(found[0].instance_name, "Beta");
        assert_eq!(found[1].file_name, "old.png");
    }
}
