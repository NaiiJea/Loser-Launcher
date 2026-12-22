use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::core::events::{DownloadProgressEvent, ProgressSink};
use crate::core::loaders::ModLoaderKind;
use crate::core::paths::AppPaths;
use crate::error::{LauncherError, LauncherResult};

const USER_AGENT: &str = concat!("LoserLauncher/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallation {
    pub path: String,
    pub major_version: u32,
    pub version_string: String,
    pub vendor: String,
    pub is_managed: bool,
}

/// Parse major version from `java -version` output (handles `1.8.0_432` -> 8 and `21.0.5` -> 21).
pub fn parse_java_major_version(version_output: &str) -> Option<(u32, String)> {
    for line in version_output.lines() {
        if let Some(start) = line.find('"') {
            let rest = &line[start + 1..];
            if let Some(end) = rest.find('"') {
                let raw = rest[..end].trim();
                let first_seg = raw.split(['.', '_', '-', '+']).next()?;
                let first_num: u32 = first_seg.parse().ok()?;
                if first_num == 1 {
                    let second_seg = raw.split(['.', '_', '-', '+']).nth(1)?;
                    let major: u32 = second_seg.parse().ok()?;
                    return Some((major, raw.to_string()));
                }
                return Some((first_num, raw.to_string()));
            }
        }
    }
    None
}

pub fn inspect_java_binary(bin: &Path, is_managed: bool) -> Option<JavaInstallation> {
    if !bin.exists() || !bin.is_file() {
        return None;
    }
    // On Windows, `javaw.exe` suppresses stdout/stderr so `-version` produces no output.
    // Probe the sibling `java.exe` / `java` binary while keeping the selected path.
    let probe_bin = match bin.file_name().and_then(|n| n.to_str()) {
        Some(name) if name.eq_ignore_ascii_case("javaw.exe") => {
            let sibling = bin.with_file_name("java.exe");
            if sibling.is_file() {
                sibling
            } else {
                bin.to_path_buf()
            }
        }
        Some(name) if name.eq_ignore_ascii_case("javaw") => {
            let sibling = bin.with_file_name("java");
            if sibling.is_file() {
                sibling
            } else {
                bin.to_path_buf()
            }
        }
        _ => bin.to_path_buf(),
    };
    let mut cmd = Command::new(&probe_bin);
    cmd.arg("-version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stderr),
        String::from_utf8_lossy(&output.stdout)
    );
    let (major_version, version_string) = parse_java_major_version(&combined)?;
    let lower = combined.to_lowercase();
    let vendor = if lower.contains("temurin") || lower.contains("adoptium") {
        "Eclipse Adoptium"
    } else if lower.contains("azul") || lower.contains("zulu") {
        "Azul Zulu"
    } else if lower.contains("graal") {
        "GraalVM"
    } else if lower.contains("corretto") {
        "Amazon Corretto"
    } else if lower.contains("openjdk") {
        "OpenJDK"
    } else {
        "Java Runtime"
    };

    Some(JavaInstallation {
        path: bin.to_string_lossy().to_string(),
        major_version,
        version_string,
        vendor: vendor.to_string(),
        is_managed,
    })
}

/// Validate a manually selected `java` or `javaw` executable path and return its version info.
pub fn validate_java_executable(raw_path: &str) -> LauncherResult<JavaInstallation> {
    let trimmed = raw_path.trim().trim_matches('"').trim();
    if trimmed.is_empty() {
        return Err(LauncherError::Java(
            "Java executable path cannot be empty.".into(),
        ));
    }
    let candidate = Path::new(trimmed);
    let canonical = std::fs::canonicalize(candidate)
        .map_err(|_| LauncherError::Java(format!("Java executable not found: {trimmed}")))?;
    if !canonical.is_file() {
        return Err(LauncherError::Java(format!(
            "Selected path is not a file: {trimmed}"
        )));
    }
    inspect_java_binary(&canonical, false).ok_or_else(|| {
        LauncherError::Java(format!(
            "Selected file is not a valid Java executable (failed `java -version`): {trimmed}"
        ))
    })
}

fn java_exe_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "java.exe"
    } else {
        "java"
    }
}

fn find_java_bin_under(dir: &Path, max_depth: usize) -> Option<PathBuf> {
    if max_depth == 0 || !dir.is_dir() {
        return None;
    }
    let direct = dir.join("bin").join(java_exe_name());
    if direct.is_file() {
        return Some(direct);
    }
    let mac_home = dir
        .join("Contents")
        .join("Home")
        .join("bin")
        .join(java_exe_name());
    if mac_home.is_file() {
        return Some(mac_home);
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return None;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_java_bin_under(&p, max_depth - 1) {
                return Some(found);
            }
        }
    }
    None
}

pub fn detect_java_installations(paths: &AppPaths) -> Vec<JavaInstallation> {
    let mut seen = HashSet::new();
    let mut results = Vec::new();

    let mut add_candidate = |bin: PathBuf, managed: bool| {
        let canonical = std::fs::canonicalize(&bin).unwrap_or_else(|_| bin.clone());
        if !seen.insert(canonical) {
            return;
        }
        if let Some(info) = inspect_java_binary(&bin, managed) {
            results.push(info);
        }
    };

    // 1. Managed Adoptium runtimes
    if let Ok(entries) = std::fs::read_dir(paths.runtimes_dir()) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.ends_with(".staging") || name.ends_with(".backup") {
                continue;
            }
            if let Some(bin) = find_java_bin_under(&entry.path(), 4) {
                add_candidate(bin, true);
            }
        }
    }

    // 2. JAVA_HOME
    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        add_candidate(
            PathBuf::from(java_home).join("bin").join(java_exe_name()),
            false,
        );
    }

    // 3. PATH
    if let Ok(path_var) = std::env::var("PATH") {
        let sep = if cfg!(target_os = "windows") {
            ';'
        } else {
            ':'
        };
        for segment in path_var.split(sep) {
            let candidate = PathBuf::from(segment).join(java_exe_name());
            if candidate.is_file() {
                add_candidate(candidate, false);
            }
        }
    }

    // 4. OS standard JVM folders
    let mut standard_dirs: Vec<PathBuf> = if cfg!(target_os = "windows") {
        vec![
            PathBuf::from(r"C:\Program Files\Eclipse Adoptium"),
            PathBuf::from(r"C:\Program Files\Java"),
            PathBuf::from(r"C:\Program Files\Zulu"),
            PathBuf::from(r"C:\Program Files\Microsoft"),
            PathBuf::from(r"C:\Program Files\BellSoft"),
            PathBuf::from(r"C:\Program Files\Amazon Corretto"),
            PathBuf::from(r"C:\Program Files\Semeru"),
            PathBuf::from(r"C:\Program Files\GraalVM"),
        ]
    } else if cfg!(target_os = "macos") {
        vec![PathBuf::from("/Library/Java/JavaVirtualMachines")]
    } else {
        vec![
            PathBuf::from("/usr/lib/jvm"),
            PathBuf::from("/usr/local/lib/jvm"),
        ]
    };

    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home_path = PathBuf::from(home);
        standard_dirs.push(home_path.join(".jdks"));
        standard_dirs.push(home_path.join(".gradle").join("jdks"));
        if !cfg!(target_os = "windows") {
            standard_dirs.push(home_path.join(".sdkman").join("candidates").join("java"));
        }
    }

    for root in standard_dirs {
        if let Ok(entries) = std::fs::read_dir(root) {
            for entry in entries.flatten() {
                if let Some(bin) = find_java_bin_under(&entry.path(), 4) {
                    add_candidate(bin, false);
                }
            }
        }
    }

    results.sort_by(|a, b| {
        b.major_version
            .cmp(&a.major_version)
            .then_with(|| b.is_managed.cmp(&a.is_managed))
    });
    results
}

fn adoptium_os_and_arch() -> (&'static str, &'static str) {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x64"
    };
    (os, arch)
}

async fn fetch_adoptium_package(
    client: &reqwest::Client,
    major_version: u32,
    os: &str,
    arch: &str,
) -> LauncherResult<Value> {
    for image_type in ["jre", "jdk"] {
        let api_url = format!(
            "https://api.adoptium.net/v3/assets/latest/{major_version}/hotspot?architecture={arch}&image_type={image_type}&os={os}&vendor=eclipse"
        );
        let res = client
            .get(&api_url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            continue;
        }
        let assets: Vec<Value> = res.error_for_status()?.json().await?;
        if let Some(pkg) = assets
            .first()
            .and_then(|a| a.get("binary"))
            .and_then(|b| b.get("package"))
        {
            return Ok(pkg.clone());
        }
    }
    Err(LauncherError::Java(format!(
        "No Adoptium Temurin {major_version} binary found for {os}/{arch}"
    )))
}

fn extract_archive_to_dir(bytes: &[u8], file_name: &str, target_dir: &Path) -> LauncherResult<()> {
    if file_name.ends_with(".zip") {
        let cursor = std::io::Cursor::new(bytes);
        let mut archive = zip::ZipArchive::new(cursor)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let Some(safe) = entry.enclosed_name() else {
                continue;
            };
            let out = target_dir.join(safe);
            if entry.is_dir() {
                std::fs::create_dir_all(&out)?;
            } else {
                if let Some(parent) = out.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                let mut buf = Vec::new();
                entry.read_to_end(&mut buf)?;
                std::fs::write(&out, buf)?;
            }
        }
    } else {
        let decoder = flate2::read::GzDecoder::new(std::io::Cursor::new(bytes));
        let mut archive = tar::Archive::new(decoder);
        archive.unpack(target_dir)?;
    }
    Ok(())
}

pub async fn download_adoptium_jre(
    client: &reqwest::Client,
    paths: &AppPaths,
    major_version: u32,
    progress: &ProgressSink,
) -> LauncherResult<JavaInstallation> {
    let (os, arch) = adoptium_os_and_arch();

    progress(DownloadProgressEvent {
        instance_id: "launcher".into(),
        stage: format!("Resolving Adoptium Temurin {major_version}"),
        current: 0,
        total: 1,
        current_file: format!("temurin-{major_version}"),
        bytes_downloaded: 0,
        done: false,
    });

    let package = fetch_adoptium_package(client, major_version, os, arch).await?;

    let dl_url = package
        .get("link")
        .and_then(|v| v.as_str())
        .ok_or_else(|| LauncherError::Java("Adoptium response missing download link".into()))?;
    let expected_sha256 = package.get("checksum").and_then(|v| v.as_str());
    let file_name = package
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("temurin-jre.tar.gz")
        .to_string();

    progress(DownloadProgressEvent {
        instance_id: "launcher".into(),
        stage: format!("Downloading Temurin {major_version}"),
        current: 0,
        total: 1,
        current_file: file_name.clone(),
        bytes_downloaded: 0,
        done: false,
    });

    let bytes = client
        .get(dl_url)
        .header("User-Agent", USER_AGENT)
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;

    if let Some(expected) = expected_sha256 {
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let actual = hex::encode(hasher.finalize());
        if !actual.eq_ignore_ascii_case(expected.trim()) {
            return Err(LauncherError::ChecksumMismatch {
                file: file_name,
                expected: expected.to_string(),
                actual,
            });
        }
    }

    let bytes_len = bytes.len() as u64;
    let target_dir = paths
        .runtimes_dir()
        .join(format!("temurin-{major_version}"));
    let staging_dir = paths
        .runtimes_dir()
        .join(format!("temurin-{major_version}.staging"));
    let backup_dir = paths
        .runtimes_dir()
        .join(format!("temurin-{major_version}.backup"));
    let file_name_bg = file_name.clone();
    let target_bg = target_dir.clone();
    let staging_bg = staging_dir.clone();
    let backup_bg = backup_dir.clone();

    let installed = tokio::task::spawn_blocking(move || -> LauncherResult<JavaInstallation> {
        if staging_bg.exists() {
            std::fs::remove_dir_all(&staging_bg)?;
        }
        std::fs::create_dir_all(&staging_bg)?;

        if let Err(err) = extract_archive_to_dir(&bytes, &file_name_bg, &staging_bg) {
            let _ = std::fs::remove_dir_all(&staging_bg);
            return Err(err);
        }

        let staged_bin = match find_java_bin_under(&staging_bg, 5) {
            Some(bin) => bin,
            None => {
                let _ = std::fs::remove_dir_all(&staging_bg);
                return Err(LauncherError::Java(format!(
                    "Extracted Temurin {major_version}, but could not locate Java binary"
                )));
            }
        };

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = std::fs::metadata(&staged_bin) {
                let mut perms = meta.permissions();
                perms.set_mode(perms.mode() | 0o111);
                let _ = std::fs::set_permissions(&staged_bin, perms);
            }
        }

        let _ = staged_bin;

        // Swap staging -> target safely so a failed install never destroys an existing runtime
        if backup_bg.exists() {
            let _ = std::fs::remove_dir_all(&backup_bg);
        }
        let had_existing = target_bg.exists();
        if had_existing {
            std::fs::rename(&target_bg, &backup_bg)?;
        }
        if let Err(err) = std::fs::rename(&staging_bg, &target_bg) {
            if had_existing && backup_bg.exists() {
                let _ = std::fs::rename(&backup_bg, &target_bg);
            }
            let _ = std::fs::remove_dir_all(&staging_bg);
            return Err(err.into());
        }
        if backup_bg.exists() {
            let _ = std::fs::remove_dir_all(&backup_bg);
        }

        let final_bin = find_java_bin_under(&target_bg, 5).ok_or_else(|| {
            LauncherError::Java(format!(
                "Installed Temurin {major_version}, but could not locate Java binary"
            ))
        })?;

        inspect_java_binary(&final_bin, true).ok_or_else(|| {
            LauncherError::Java(format!(
                "Downloaded Temurin {major_version} failed version probe"
            ))
        })
    })
    .await
    .map_err(|e| LauncherError::Java(format!("Runtime extraction task failed: {e}")))??;

    progress(DownloadProgressEvent {
        instance_id: "launcher".into(),
        stage: format!("Temurin {major_version} ready"),
        current: 1,
        total: 1,
        current_file: file_name,
        bytes_downloaded: bytes_len,
        done: true,
    });

    Ok(installed)
}

/// Compute the effective minimum Java major version for an instance.
///
/// Vanilla legacy versions (e.g. 1.8.9) keep Java 8, while Ornithe instances
/// enforce at least Java 17 so modern Ornithe mods (`legacy-lwjgl3`,
/// `axolotlclient`, `argentum`) launch with Temurin 17+.
pub fn required_java_for_loader(manifest_java_major: u32, loader: ModLoaderKind) -> u32 {
    match loader {
        ModLoaderKind::Ornithe => manifest_java_major.max(17),
        _ => manifest_java_major,
    }
}

pub async fn ensure_java_for_version(
    client: &reqwest::Client,
    paths: &AppPaths,
    required_major: u32,
    progress: &ProgressSink,
) -> LauncherResult<JavaInstallation> {
    let paths_scan = paths.clone();
    let installed = tokio::task::spawn_blocking(move || detect_java_installations(&paths_scan))
        .await
        .map_err(|e| LauncherError::Java(format!("Java detection task failed: {e}")))?;

    // Exact match preferred (especially for legacy Java 8), otherwise lowest compatible >= required_major for modern
    if let Some(exact) = installed.iter().find(|j| j.major_version == required_major) {
        return Ok(exact.clone());
    }
    if required_major >= 17 {
        if let Some(newer) = installed
            .iter()
            .filter(|j| j.major_version >= required_major)
            .min_by_key(|j| j.major_version)
        {
            return Ok(newer.clone());
        }
    }
    download_adoptium_jre(client, paths, required_major, progress).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_legacy_and_modern_java_versions() {
        let j8 = r#"openjdk version "1.8.0_432"
OpenJDK Runtime Environment (Temurin)(build 1.8.0_432-b06)"#;
        assert_eq!(parse_java_major_version(j8), Some((8, "1.8.0_432".into())));

        let j17 = r#"openjdk version "17.0.13" 2024-10-15"#;
        assert_eq!(parse_java_major_version(j17), Some((17, "17.0.13".into())));

        let j21 = r#"openjdk version "21.0.5" 2024-10-15 LTS"#;
        assert_eq!(parse_java_major_version(j21), Some((21, "21.0.5".into())));

        let j25 = r#"openjdk version "25.0.1" 2025-10-21"#;
        assert_eq!(parse_java_major_version(j25), Some((25, "25.0.1".into())));
    }

    #[test]
    fn selects_java_17_for_ornithe_and_preserves_java_8_for_vanilla() {
        assert_eq!(required_java_for_loader(8, ModLoaderKind::Vanilla), 8);
        assert_eq!(required_java_for_loader(8, ModLoaderKind::Ornithe), 17);
        assert_eq!(required_java_for_loader(21, ModLoaderKind::Ornithe), 21);
        assert_eq!(required_java_for_loader(8, ModLoaderKind::Fabric), 8);
        assert_eq!(required_java_for_loader(21, ModLoaderKind::Fabric), 21);
    }

    #[test]
    fn validates_java_executable_rejects_empty_and_missing_paths() {
        assert!(validate_java_executable("   ").is_err());
        assert!(validate_java_executable(" \"  \" ").is_err());
        let err = validate_java_executable(r#"  "C:\nonexistent\path\to\java.exe"  "#).unwrap_err();
        assert!(err
            .to_string()
            .contains(r"Java executable not found: C:\nonexistent\path\to\java.exe"));
        assert!(validate_java_executable("C:\\nonexistent\\path\\to\\java.exe").is_err());
    }
}
