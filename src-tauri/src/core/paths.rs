use std::path::PathBuf;

use directories::ProjectDirs;

use crate::error::{LauncherError, LauncherResult};

#[derive(Debug, Clone)]
pub struct AppPaths {
    base_dir: PathBuf,
}

impl AppPaths {
    pub fn default_system() -> LauncherResult<Self> {
        let proj = ProjectDirs::from("com", "loserlauncher", "LoserLauncher").ok_or_else(|| {
            LauncherError::Process("Unable to locate OS app data directory".into())
        })?;
        let base_dir = proj.data_local_dir().to_path_buf();
        let paths = Self { base_dir };
        paths.ensure_dirs()?;
        Ok(paths)
    }

    pub fn with_base(base_dir: PathBuf) -> LauncherResult<Self> {
        let paths = Self { base_dir };
        paths.ensure_dirs()?;
        Ok(paths)
    }

    pub fn ensure_dirs(&self) -> LauncherResult<()> {
        for dir in [
            self.base_dir(),
            self.instances_root(),
            self.versions_dir(),
            self.libraries_dir(),
            self.assets_dir(),
            self.assets_indexes_dir(),
            self.assets_objects_dir(),
            self.runtimes_dir(),
            self.logs_dir(),
        ] {
            std::fs::create_dir_all(dir)?;
        }
        Ok(())
    }

    pub fn base_dir(&self) -> PathBuf {
        self.base_dir.clone()
    }

    pub fn instances_file(&self) -> PathBuf {
        self.base_dir.join("instances.json")
    }

    pub fn settings_file(&self) -> PathBuf {
        self.base_dir.join("settings.json")
    }

    pub fn accounts_file(&self) -> PathBuf {
        self.base_dir.join("accounts.json")
    }

    pub fn msa_db_file(&self) -> PathBuf {
        self.base_dir.join("msa_accounts.json")
    }

    pub fn instances_root(&self) -> PathBuf {
        self.base_dir.join("instances")
    }

    pub fn instance_dir(&self, instance_id: &str) -> PathBuf {
        self.instances_root().join(instance_id)
    }

    pub fn versions_dir(&self) -> PathBuf {
        self.base_dir.join("meta").join("versions")
    }

    pub fn libraries_dir(&self) -> PathBuf {
        self.base_dir.join("meta").join("libraries")
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.base_dir.join("meta").join("assets")
    }

    pub fn assets_indexes_dir(&self) -> PathBuf {
        self.assets_dir().join("indexes")
    }

    pub fn assets_objects_dir(&self) -> PathBuf {
        self.assets_dir().join("objects")
    }

    pub fn runtimes_dir(&self) -> PathBuf {
        self.base_dir.join("runtimes")
    }

    pub fn logs_dir(&self) -> PathBuf {
        self.base_dir.join("logs")
    }
}
