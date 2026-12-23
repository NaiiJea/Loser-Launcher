use std::path::Path;
use std::sync::{Arc, Mutex};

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
    #[serde(default)]
    pub java_major_override: Option<u32>,
    #[serde(default)]
    pub java_path_override: Option<String>,
    #[serde(default)]
    pub quick_connect_server: Option<String>,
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
    #[serde(default)]
    pub java_major_override: Option<u32>,
    #[serde(default)]
    pub java_path_override: Option<String>,
    #[serde(default)]
    pub quick_connect_server: Option<String>,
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
    #[serde(default)]
    pub java_path_override: Option<String>,
    #[serde(default)]
    pub quick_connect_server: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMod {
    pub file_name: String,
    pub enabled: bool,
    pub size_bytes: u64,
    pub display_name: String,
}

#[derive(Clone)]
pub struct InstanceManager {
    paths: AppPaths,
    io_lock: Arc<Mutex<()>>,
}

impl InstanceManager {
    pub fn new(paths: AppPaths) -> Self {
        Self {
            paths,
            io_lock: Arc::new(Mutex::new(())),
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
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut tmp_name = target.file_name().unwrap_or_default().to_os_string();
        tmp_name.push(format!(".{}.tmp", Uuid::new_v4()));
        let tmp = target.with_file_name(tmp_name);
        let data = serde_json::to_string_pretty(instances)?;
        if let Err(err) = std::fs::write(&tmp, data) {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.into());
        }
        if let Err(err) = std::fs::rename(&tmp, &target) {
            let _ = std::fs::remove_file(&tmp);
            return Err(err.into());
        }
        Ok(())
    }

    pub fn list(&self) -> LauncherResult<Vec<Instance>> {
        let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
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
            return Err(LauncherError::InvalidInput(
                "Instance name cannot be empty".into(),
            ));
        }
        let mc_version = req.mc_version.trim();
        if mc_version.is_empty() {
            return Err(LauncherError::InvalidInput(
                "Minecraft version is required".into(),
            ));
        }
        let ram_min = req.ram_min_mb.clamp(512, 32768);
        let ram_max = req.ram_max_mb.clamp(ram_min, 32768);
        let jvm_args = validate_instance_text_field(&req.jvm_args, "JVM arguments")?;
        let java_path_override = match req.java_path_override.as_deref() {
            Some(raw) => {
                let cleaned = validate_instance_text_field(raw, "Java path override")?;
                if cleaned.is_empty() {
                    None
                } else {
                    Some(cleaned)
                }
            }
            None => None,
        };
        let quick_connect_server = validate_quick_connect_field(req.quick_connect_server)?;

        let id = Uuid::new_v4().to_string();
        let game_dir = self.paths.instance_dir(&id);
        for sub in [
            "mods",
            "resourcepacks",
            "shaderpacks",
            "screenshots",
            "config",
            "saves",
        ] {
            std::fs::create_dir_all(game_dir.join(sub))?;
        }

        let instance = Instance {
            id,
            name: name.to_string(),
            mc_version: mc_version.to_string(),
            loader: req.loader,
            loader_version: if req.loader == ModLoaderKind::Vanilla {
                None
            } else {
                req.loader_version.filter(|s| !s.trim().is_empty())
            },
            ram_min_mb: ram_min,
            ram_max_mb: ram_max,
            jvm_args,
            game_dir: game_dir.to_string_lossy().to_string(),
            width: req.width.filter(|&v| v > 0),
            height: req.height.filter(|&v| v > 0),
            last_played: None,
            created_at: Utc::now().to_rfc3339(),
            mod_count: 0,
            signature_pack_id: req.signature_pack_id,
            total_playtime_secs: 0,
            java_major_override: req.java_major_override,
            java_path_override,
            quick_connect_server,
        };

        let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = self.read_raw()?;
        list.insert(0, instance.clone());
        self.write_raw(&list)?;
        Ok(instance)
    }

    pub fn update(&self, req: UpdateInstanceRequest) -> LauncherResult<Instance> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err(LauncherError::InvalidInput(
                "Instance name cannot be empty".into(),
            ));
        }
        let mc_version = req.mc_version.trim();
        if mc_version.is_empty() {
            return Err(LauncherError::InvalidInput(
                "Minecraft version is required".into(),
            ));
        }
        let ram_min = req.ram_min_mb.clamp(512, 32768);
        let ram_max = req.ram_max_mb.clamp(ram_min, 32768);
        let jvm_args = validate_instance_text_field(&req.jvm_args, "JVM arguments")?;
        let java_path_override = match req.java_path_override.as_deref() {
            Some(raw) => {
                let cleaned = validate_instance_text_field(raw, "Java path override")?;
                if cleaned.is_empty() {
                    None
                } else {
                    Some(cleaned)
                }
            }
            None => None,
        };
        let quick_connect_server = validate_quick_connect_field(req.quick_connect_server)?;

        let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = self.read_raw()?;
        let Some(target) = list.iter_mut().find(|i| i.id == req.id) else {
            return Err(LauncherError::NotFound(format!(
                "Instance '{}' not found",
                req.id
            )));
        };

        target.name = name.to_string();
        target.mc_version = mc_version.to_string();
        target.loader = req.loader;
        target.loader_version = if req.loader == ModLoaderKind::Vanilla {
            None
        } else {
            req.loader_version.filter(|s| !s.trim().is_empty())
        };
        target.ram_min_mb = ram_min;
        target.ram_max_mb = ram_max;
        target.jvm_args = jvm_args;
        target.width = req.width.filter(|&v| v > 0);
        target.height = req.height.filter(|&v| v > 0);
        target.java_path_override = java_path_override;
        target.quick_connect_server = quick_connect_server;
        target.mod_count = count_mods_in_dir(Path::new(&target.game_dir));

        let updated = target.clone();
        self.write_raw(&list)?;
        Ok(updated)
    }

    pub fn delete(&self, id: &str) -> LauncherResult<()> {
        let removed = {
            let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
            let mut list = self.read_raw()?;
            let Some(pos) = list.iter().position(|i| i.id == id) else {
                return Err(LauncherError::NotFound(format!(
                    "Instance '{id}' not found"
                )));
            };
            let removed = list.remove(pos);
            self.write_raw(&list)?;
            removed
        };

        let dir = Path::new(&removed.game_dir);
        let root = self.paths.instances_root();
        if dir.exists() && root.exists() {
            if let (Ok(canonical_dir), Ok(canonical_root)) =
                (std::fs::canonicalize(dir), std::fs::canonicalize(&root))
            {
                if canonical_dir.starts_with(&canonical_root) && canonical_dir != canonical_root {
                    std::fs::remove_dir_all(canonical_dir)?;
                }
            }
        }
        Ok(())
    }

    pub fn touch_last_played(&self, id: &str) -> LauncherResult<()> {
        let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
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
        validate_safe_mod_filename(file_name)?;
        let inst = self.get(id)?;
        let mods_dir = Path::new(&inst.game_dir).join("mods");
        let src = mods_dir.join(file_name);
        if !src.exists() {
            return Err(LauncherError::NotFound(format!(
                "Mod file '{file_name}' not found"
            )));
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

    pub fn delete_mod(&self, id: &str, file_name: &str) -> LauncherResult<()> {
        validate_safe_mod_filename(file_name)?;
        let inst = self.get(id)?;
        let target = Path::new(&inst.game_dir).join("mods").join(file_name);
        if target.exists() {
            std::fs::remove_file(target)?;
        }
        Ok(())
    }

    pub fn add_playtime(&self, id: &str, elapsed_secs: u64) -> LauncherResult<()> {
        let _guard = self.io_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut list = self.read_raw()?;
        if let Some(target) = list.iter_mut().find(|i| i.id == id) {
            target.total_playtime_secs = target.total_playtime_secs.saturating_add(elapsed_secs);
            target.last_played = Some(Utc::now().to_rfc3339());
            self.write_raw(&list)?;
        }
        Ok(())
    }
}

fn validate_instance_text_field(raw: &str, field_name: &str) -> LauncherResult<String> {
    let trimmed = raw.trim();
    if trimmed.contains(['\0', '\r', '\n']) {
        return Err(LauncherError::InvalidInput(format!(
            "{field_name} cannot contain newline or NUL characters."
        )));
    }
    Ok(trimmed.to_string())
}

fn validate_quick_connect_field(raw: Option<String>) -> LauncherResult<Option<String>> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = validate_instance_text_field(&value, "Quick-connect server")?;
    if trimmed.is_empty() {
        return Ok(None);
    }
    if crate::core::launcher::parse_quick_connect_server(&trimmed).is_none() {
        return Err(LauncherError::InvalidInput(
            "Invalid quick-connect server address. Use host, host:port, or [ipv6]:port.".into(),
        ));
    }
    Ok(Some(trimmed))
}

pub fn validate_safe_filename(file_name: &str) -> LauncherResult<()> {
    if file_name.is_empty()
        || file_name == "."
        || file_name == ".."
        || file_name.contains('\0')
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err(LauncherError::InvalidInput("Invalid mod filename".into()));
    }
    Ok(())
}

pub fn validate_safe_mod_filename(file_name: &str) -> LauncherResult<()> {
    validate_safe_filename(file_name)?;
    if !file_name.ends_with(".jar") && !file_name.ends_with(".jar.disabled") {
        return Err(LauncherError::InvalidInput(
            "Only .jar and .jar.disabled mod files can be modified".into(),
        ));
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
                java_major_override: None,
                java_path_override: None,
                quick_connect_server: Some("  play.example.com:25565  ".into()),
            })
            .unwrap();

        assert!(Path::new(&created.game_dir).join("mods").exists());
        assert_eq!(
            created.quick_connect_server.as_deref(),
            Some("play.example.com:25565")
        );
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
                java_path_override: Some("  /usr/bin/java  ".into()),
                quick_connect_server: Some("   ".into()),
            })
            .unwrap();
        assert_eq!(updated.name, "Renamed Fabric");
        assert_eq!(updated.ram_max_mb, 6144);
        assert_eq!(updated.java_path_override.as_deref(), Some("/usr/bin/java"));
        assert_eq!(updated.quick_connect_server, None);

        // Reject empty mc_version on update
        assert!(mgr
            .update(UpdateInstanceRequest {
                id: created.id.clone(),
                name: "Bad".into(),
                mc_version: "   ".into(),
                loader: ModLoaderKind::Vanilla,
                loader_version: None,
                ram_min_mb: 1024,
                ram_max_mb: 2048,
                jvm_args: String::new(),
                width: None,
                height: None,
                java_path_override: None,
                quick_connect_server: None,
            })
            .is_err());

        // Test mod toggle inside isolated gameDir
        let mod_path = Path::new(&created.game_dir).join("mods").join("sodium.jar");
        std::fs::write(&mod_path, b"fakejar").unwrap();
        let mods = mgr.list_mods(&created.id).unwrap();
        assert_eq!(mods.len(), 1);
        let toggled = mgr.toggle_mod(&created.id, "sodium.jar", false).unwrap();
        assert!(!toggled.enabled);
        assert_eq!(toggled.file_name, "sodium.jar.disabled");
        assert!(mgr.delete_mod(&created.id, "notes.txt").is_err());

        mgr.delete(&created.id).unwrap();
        assert_eq!(mgr.list().unwrap().len(), 0);
        assert!(!Path::new(&created.game_dir).exists());
    }

    #[test]
    fn validates_safe_mod_filenames() {
        assert!(validate_safe_mod_filename("sodium.jar").is_ok());
        assert!(validate_safe_mod_filename("sodium.jar.disabled").is_ok());
        assert!(validate_safe_mod_filename("../evil.jar").is_err());
        assert!(validate_safe_mod_filename("a/b.jar").is_err());
        assert!(validate_safe_mod_filename("a\0b.jar").is_err());
        assert!(validate_safe_mod_filename(".").is_err());
        assert!(validate_safe_mod_filename("config.json").is_err());
    }

    #[test]
    fn rejects_invalid_quick_connect_and_control_chars_on_create_and_update() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let mgr = InstanceManager::new(paths);

        let bad_server = mgr.create(CreateInstanceRequest {
            name: "Bad Server".into(),
            mc_version: "1.21.4".into(),
            loader: ModLoaderKind::Vanilla,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 2048,
            jvm_args: String::new(),
            width: None,
            height: None,
            signature_pack_id: None,
            java_major_override: None,
            java_path_override: None,
            quick_connect_server: Some("--demo".into()),
        });
        assert!(bad_server.is_err());

        let bad_jvm = mgr.create(CreateInstanceRequest {
            name: "Bad JVM".into(),
            mc_version: "1.21.4".into(),
            loader: ModLoaderKind::Vanilla,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 2048,
            jvm_args: "-XX:+UseG1GC\n-Xmx8G".into(),
            width: None,
            height: None,
            signature_pack_id: None,
            java_major_override: None,
            java_path_override: None,
            quick_connect_server: None,
        });
        assert!(bad_jvm.is_err());

        let created = mgr
            .create(CreateInstanceRequest {
                name: "Valid".into(),
                mc_version: "1.21.4".into(),
                loader: ModLoaderKind::Vanilla,
                loader_version: None,
                ram_min_mb: 1024,
                ram_max_mb: 2048,
                jvm_args: String::new(),
                width: None,
                height: None,
                signature_pack_id: None,
                java_major_override: None,
                java_path_override: None,
                quick_connect_server: None,
            })
            .unwrap();

        assert!(mgr
            .update(UpdateInstanceRequest {
                id: created.id.clone(),
                name: "Valid".into(),
                mc_version: "1.21.4".into(),
                loader: ModLoaderKind::Vanilla,
                loader_version: None,
                ram_min_mb: 1024,
                ram_max_mb: 2048,
                jvm_args: String::new(),
                width: None,
                height: None,
                java_path_override: None,
                quick_connect_server: Some("[not-ipv6]:25565".into()),
            })
            .is_err());

        assert!(mgr
            .update(UpdateInstanceRequest {
                id: created.id,
                name: "Valid".into(),
                mc_version: "1.21.4".into(),
                loader: ModLoaderKind::Vanilla,
                loader_version: None,
                ram_min_mb: 1024,
                ram_max_mb: 2048,
                jvm_args: "bad\0arg".into(),
                width: None,
                height: None,
                java_path_override: None,
                quick_connect_server: None,
            })
            .is_err());
    }
}
