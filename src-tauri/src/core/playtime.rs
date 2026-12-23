use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::core::instances::InstanceManager;

#[derive(Clone, Default)]
pub struct PlaytimeTracker {
    active: Arc<Mutex<Option<(String, Instant)>>>,
}

impl PlaytimeTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start(&self, instance_id: &str) {
        if let Ok(mut guard) = self.active.lock() {
            *guard = Some((instance_id.to_string(), Instant::now()));
        }
    }

    /// Finish the currently tracked session and persist elapsed seconds to the instance JSON.
    pub fn finish(&self, instances: &InstanceManager) -> Option<(String, u64)> {
        let entry = self.active.lock().ok()?.take()?;
        let elapsed = entry.1.elapsed().as_secs();
        if elapsed > 0 {
            let _ = instances.add_playtime(&entry.0, elapsed);
        }
        Some((entry.0, elapsed))
    }
}

pub fn format_playtime(secs: u64) -> String {
    if secs < 60 {
        return "0m".to_string();
    }
    if secs < 3600 {
        return format!("{}m", secs / 60);
    }
    let hours = secs as f64 / 3600.0;
    format!("{hours:.1}h")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::instances::CreateInstanceRequest;
    use crate::core::loaders::ModLoaderKind;
    use crate::core::paths::AppPaths;
    use tempfile::tempdir;

    #[test]
    fn formats_playtime_compactly() {
        assert_eq!(format_playtime(0), "0m");
        assert_eq!(format_playtime(45), "0m");
        assert_eq!(format_playtime(2700), "45m");
        assert_eq!(format_playtime(3600), "1.0h");
        assert_eq!(format_playtime(51120), "14.2h");
    }

    #[test]
    fn persists_elapsed_playtime_on_instance() {
        let tmp = tempdir().unwrap();
        let paths = AppPaths::with_base(tmp.path().to_path_buf()).unwrap();
        let mgr = InstanceManager::new(paths);
        let inst = mgr
            .create(CreateInstanceRequest {
                name: "Playtime Test".into(),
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

        assert_eq!(inst.total_playtime_secs, 0);
        mgr.add_playtime(&inst.id, 120).unwrap();
        mgr.add_playtime(&inst.id, 300).unwrap();
        let updated = mgr.get(&inst.id).unwrap();
        assert_eq!(updated.total_playtime_secs, 420);
        assert!(updated.last_played.is_some());
    }
}
