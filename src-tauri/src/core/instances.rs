use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::core::loaders::ModLoaderKind;
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoaderKind,
    pub loader_version: Option<String>,
    pub ram_min_mb: u32,
    pub ram_max_mb: u32,
    pub jvm_args: String,
    pub game_dir: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub last_played: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub mod_count: usize,
    #[serde(default)]
    pub signature_pack_id: Option<String>,
    #[serde(default)]
    pub total_playtime_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceRequest {
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoaderKind,
    pub loader_version: Option<String>,
    pub ram_min_mb: u32,
    pub ram_max_mb: u32,
    pub jvm_args: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[serde(default)]
    pub signature_pack_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstanceRequest {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoaderKind,
    pub loader_version: Option<String>,
    pub ram_min_mb: u32,
    pub ram_max_mb: u32,
    pub jvm_args: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMod {
    pub file_name: String,
    pub enabled: bool,
    pub size_bytes: u64,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentPackItem {
    pub file_name: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

#[derive(Clone)]
pub struct InstanceManager {
    paths: AppPaths,
    lock: std::sync::Arc<std::sync::Mutex<()>>,
}

impl InstanceManager {
    pub fn new(paths: AppPaths) -> Self {
        Self {
            paths,
            lock: std::sync::Arc::new(std::sync::Mutex::new(())),
        }
    }

    fn read_raw(&self) -> LauncherResult<Vec<Instance>> {
        let file = self.paths.instances_file();
        if !file.exists() {
            return Ok(vec![]);
        }
        let raw = std::fs::read_to_string(file)?;
        if raw.trim().is_empty() {
            return Ok(vec![]);
        }
        let list: Vec<Instance> = serde_json::from_str(&raw)?;
        Ok(list)
    }

    fn write_raw(&self, instances: &[Instance]) -> LauncherResult<()> {
        let target = self.paths.instances_file();
        let tmp = target.with_file_name(format!("instances.{}.tmp", Uuid::new_v4()));
        let data = serde_json::to_string_pretty(instances)?;
        std::fs::write(&tmp, data)?;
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
        Ok(())
    }

    pub fn list(&self) -> LauncherResult<Vec<Instance>> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
        let mut list = self.read_raw()?;
        for inst in &mut list {
            inst.mod_count = count_mods_in_dir(Path::new(&inst.game_dir));
        }
        Ok(list)
    }

    pub fn get(&self, id: &str) -> LauncherResult<Instance> {
        self.list()?
            .into_iter()
            .find(|i| i.id == id)
            .ok_or_else(|| LauncherError::NotFound(format!("Instance '{id}' not found")))
    }

    pub fn create(&self, req: CreateInstanceRequest) -> LauncherResult<Instance> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(LauncherError::InvalidInput("Instance name cannot be empty".into()));
        }
        if req.mc_version.trim().is_empty() {
            return Err(LauncherError::InvalidInput("Minecraft version is required".into()));
        }
        let ram_min = req.ram_min_mb.clamp(512, 32768);
        let ram_max = req.ram_max_mb.clamp(ram_min, 32768);

        let id = Uuid::new_v4().to_string();
        let game_dir = self.paths.instance_dir(&id);
        std::fs::create_dir_all(game_dir.join("mods"))?;
        std::fs::create_dir_all(game_dir.join("resourcepacks"))?;
        std::fs::create_dir_all(game_dir.join("shaderpacks"))?;
        std::fs::create_dir_all(game_dir.join("screenshots"))?;
        std::fs::create_dir_all(game_dir.join("config"))?;
        std::fs::create_dir_all(game_dir.join("saves"))?;

        let instance = Instance {
            id,
            name: name.to_string(),
            mc_version: req.mc_version.trim().to_string(),
            loader: req.loader,
            loader_version: if req.loader == ModLoaderKind::Vanilla {
                None
            } else {
                req.loader_version.filter(|s| !s.trim().is_empty())
            },
            ram_min_mb: ram_min,
            ram_max_mb: ram_max,
            jvm_args: req.jvm_args.trim().to_string(),
            game_dir: game_dir.to_string_lossy().to_string(),
            width: req.width,
            height: req.height,
            last_played: None,
            created_at: Utc::now().to_rfc3339(),
            mod_count: 0,
            signature_pack_id: req.signature_pack_id,
            total_playtime_secs: 0,
        };

        let _guard = self
            .lock
            .lock()
            .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
        let mut list = self.read_raw()?;
        list.insert(0, instance.clone());
        self.write_raw(&list)?;
        Ok(instance)
    }

    pub fn update(&self, req: UpdateInstanceRequest) -> LauncherResult<Instance> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(LauncherError::InvalidInput("Instance name cannot be empty".into()));
        }
        let ram_min = req.ram_min_mb.clamp(512, 32768);
        let ram_max = req.ram_max_mb.clamp(ram_min, 32768);

        let _guard = self
            .lock
            .lock()
            .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
        let mut list = self.read_raw()?;
        let Some(target) = list.iter_mut().find(|i| i.id == req.id) else {
            return Err(LauncherError::NotFound(format!("Instance '{}' not found", req.id)));
        };

        target.name = name.to_string();
        target.mc_version = req.mc_version.trim().to_string();
        target.loader = req.loader;
        target.loader_version = if req.loader == ModLoaderKind::Vanilla {
            None
        } else {
            req.loader_version.filter(|s| !s.trim().is_empty())
        };
        target.ram_min_mb = ram_min;
        target.ram_max_mb = ram_max;
        target.jvm_args = req.jvm_args.trim().to_string();
        target.width = req.width;
        target.height = req.height;
        target.mod_count = count_mods_in_dir(Path::new(&target.game_dir));

        let updated = target.clone();
        self.write_raw(&list)?;
        Ok(updated)
    }

    pub fn delete(&self, id: &str) -> LauncherResult<()> {
        let removed = {
            let _guard = self
                .lock
                .lock()
                .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
            let mut list = self.read_raw()?;
            let Some(pos) = list.iter().position(|i| i.id == id) else {
                return Err(LauncherError::NotFound(format!("Instance '{id}' not found")));
            };
            let removed = list.remove(pos);
            self.write_raw(&list)?;
            removed
        };

        let dir = Path::new(&removed.game_dir);
        if dir.exists() && dir.starts_with(self.paths.instances_root()) {
            std::fs::remove_dir_all(dir)?;
        }
        Ok(())
    }

    pub fn touch_last_played(&self, id: &str) -> LauncherResult<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
        let mut list = self.read_raw()?;
        if let Some(target) = list.iter_mut().find(|i| i.id == id) {
            target.last_played = Some(Utc::now().to_rfc3339());
            self.write_raw(&list)?;
        }
        Ok(())
    }

    pub fn list_mods(&self, id: &str) -> LauncherResult<Vec<InstalledMod>> {
        let inst = self.get(id)?;
        let mods_dir = Path::new(&inst.game_dir).join("mods");
        if !mods_dir.exists() {
            return Ok(vec![]);
        }
        let mut mods = Vec::new();
        for entry in std::fs::read_dir(mods_dir)? {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            let enabled = file_name.ends_with(".jar");
            if !enabled && !file_name.ends_with(".jar.disabled") {
                continue;
            }
            let display_name = file_name
                .trim_end_matches(".disabled")
                .trim_end_matches(".jar")
                .to_string();
            let size_bytes = entry.metadata()?.len();
            mods.push(InstalledMod {
                file_name,
                enabled,
                size_bytes,
                display_name,
            });
        }
        mods.sort_by_key(|a| a.file_name.to_lowercase());
        Ok(mods)
    }

    pub fn toggle_mod(
        &self,
        id: &str,
        file_name: &str,
        enabled: bool,
    ) -> LauncherResult<InstalledMod> {
        validate_safe_filename(file_name)?;
        let inst = self.get(id)?;
        let mods_dir = Path::new(&inst.game_dir).join("mods");
        let src = mods_dir.join(file_name);
        if !src.exists() {
            return Err(LauncherError::NotFound(format!("Mod file '{file_name}' not found")));
        }
        let base = file_name.trim_end_matches(".disabled");
        let next_name = if enabled {
            base.to_string()
        } else {
            format!("{base}.disabled")
        };
        let dst = mods_dir.join(&next_name);
        if src != dst {
            std::fs::rename(&src, &dst)?;
        }
        let size_bytes = std::fs::metadata(&dst)?.len();
        Ok(InstalledMod {
            display_name: base.trim_end_matches(".jar").to_string(),
            file_name: next_name,
            enabled,
            size_bytes,
        })
    }

    pub fn add_playtime(&self, id: &str, elapsed_secs: u64) -> LauncherResult<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| LauncherError::Process("Instance store lock poisoned".into()))?;
        let mut list = self.read_raw()?;
        if let Some(target) = list.iter_mut().find(|i| i.id == id) {
            target.total_playtime_secs = target.total_playtime_secs.saturating_add(elapsed_secs);
            target.last_played = Some(Utc::now().to_rfc3339());
            self.write_raw(&list)?;
        }
        Ok(())
    }

    pub fn content_pack_dir(&self, id: &str, kind: &str) -> LauncherResult<std::path::PathBuf> {
        let subdir = match kind.trim().to_lowercase().as_str() {
            "resourcepacks" => "resourcepacks",
            "shaderpacks" => "shaderpacks",
            _ => {
                return Err(LauncherError::InvalidInput(
                    "Invalid pack kind (expected resourcepacks or shaderpacks)".into(),
                ))
            }
        };
        let inst = self.get(id)?;
        let dir = Path::new(&inst.game_dir).join(subdir);
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn list_content_packs(&self, id: &str, kind: &str) -> LauncherResult<Vec<ContentPackItem>> {
        let dir = self.content_pack_dir(id, kind)?;
        let mut items = Vec::new();
        for entry in std::fs::read_dir(dir)? {
            let entry = entry?;
            let ft = entry.file_type()?;
            let file_name = entry.file_name().to_string_lossy().to_string();
            if ft.is_file() && !file_name.to_lowercase().ends_with(".zip") {
                continue;
            }
            if !ft.is_file() && !ft.is_dir() {
                continue;
            }
            let size_bytes = if ft.is_file() {
                entry.metadata()?.len()
            } else {
                0
            };
            items.push(ContentPackItem {
                file_name,
                is_dir: ft.is_dir(),
                size_bytes,
            });
        }
        items.sort_by_key(|a| a.file_name.to_lowercase());
        Ok(items)
    }

    pub fn import_content_pack(
        &self,
        id: &str,
        kind: &str,
        src: &Path,
    ) -> LauncherResult<ContentPackItem> {
        if !src.is_file() {
            return Err(LauncherError::NotFound("Pack file not found".into()));
        }
        let file_name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or_else(|| LauncherError::InvalidInput("Invalid pack filename".into()))?;
        if !file_name.to_lowercase().ends_with(".zip") {
            return Err(LauncherError::InvalidInput("Only .zip packs are supported".into()));
        }
        validate_safe_filename(&file_name)?;
        let dir = self.content_pack_dir(id, kind)?;
        let dest = dir.join(&file_name);
        std::fs::copy(src, &dest)?;
        let size_bytes = std::fs::metadata(&dest)?.len();
        Ok(ContentPackItem {
            file_name,
            is_dir: false,
            size_bytes,
        })
    }

    pub fn delete_content_pack(&self, id: &str, kind: &str, file_name: &str) -> LauncherResult<()> {
        validate_safe_filename(file_name)?;
        let dir = self.content_pack_dir(id, kind)?;
        let target = dir.join(file_name);
        if target.is_dir() {
            std::fs::remove_dir_all(target)?;
        } else if target.exists() {
            std::fs::remove_file(target)?;
        }
        Ok(())
    }

    pub fn delete_mod(&self, id: &str, file_name: &str) -> LauncherResult<()> {
        validate_safe_filename(file_name)?;
        let inst = self.get(id)?;
        let target = Path::new(&inst.game_dir).join("mods").join(file_name);
        if target.exists() {
            std::fs::remove_file(target)?;
        }
        Ok(())
    }
}

pub fn validate_safe_filename(file_name: &str) -> LauncherResult<()> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err(LauncherError::InvalidInput("Invalid mod filename".into()));
    }
    Ok(())
}

fn count_mods_in_dir(game_dir: &Path) -> usize {
    let mods_dir = game_dir.join("mods");
    let Ok(entries) = std::fs::read_dir(mods_dir) else {
        return 0;
    };
    entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.ends_with(".jar") || name.ends_with(".jar.disabled")
        })
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn instance_crud_and_isolated_dir_cleanup() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let mgr = InstanceManager::new(paths);

        let created = mgr
            .create(CreateInstanceRequest {
                name: "Test Fabric".into(),
                mc_version: "1.21.4".into(),
                loader: ModLoaderKind::Fabric,
                loader_version: Some("0.16.10".into()),
                ram_min_mb: 1024,
                ram_max_mb: 4096,
                jvm_args: "-XX:+UseG1GC".into(),
                width: Some(1280),
                height: Some(720),
                signature_pack_id: None,
            })
            .unwrap();

        assert!(Path::new(&created.game_dir).join("mods").exists());
        assert_eq!(mgr.list().unwrap().len(), 1);

        let updated = mgr
            .update(UpdateInstanceRequest {
                id: created.id.clone(),
                name: "Renamed Fabric".into(),
                mc_version: "1.21.4".into(),
                loader: ModLoaderKind::Fabric,
                loader_version: Some("0.16.10".into()),
                ram_min_mb: 2048,
                ram_max_mb: 6144,
                jvm_args: "-XX:+UseZGC".into(),
                width: None,
                height: None,
            })
            .unwrap();
        assert_eq!(updated.name, "Renamed Fabric");
        assert_eq!(updated.ram_max_mb, 6144);

        // Test mod toggle inside isolated gameDir
        let mod_path = Path::new(&created.game_dir).join("mods").join("sodium.jar");
        std::fs::write(&mod_path, b"fakejar").unwrap();
        let mods = mgr.list_mods(&created.id).unwrap();
        assert_eq!(mods.len(), 1);
        let toggled = mgr.toggle_mod(&created.id, "sodium.jar", false).unwrap();
        assert!(!toggled.enabled);
        assert_eq!(toggled.file_name, "sodium.jar.disabled");

        mgr.delete(&created.id).unwrap();
        assert_eq!(mgr.list().unwrap().len(), 0);
        assert!(!Path::new(&created.game_dir).exists());
    }
}
