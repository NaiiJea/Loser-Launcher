use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum InstallerError {
    #[error("Network request failed: {0}")]
    Network(String),

    #[error("GitHub API error ({status}): {message}")]
    GitHubApi { status: u16, message: String },

    #[error("No compatible Windows release asset found for {0}")]
    NoCompatibleAsset(String),

    #[error("Checksum verification failed: expected {expected}, got {actual}")]
    ChecksumMismatch { expected: String, actual: String },

    #[error("Invalid checksum file: {0}")]
    InvalidChecksum(String),

    #[error("Archive extraction failed: {0}")]
    Archive(String),

    #[error("Installation failed: {0}")]
    Install(String),

    #[error("Shortcut creation failed: {0}")]
    Shortcut(String),

    #[error("Windows registry update failed: {0}")]
    Registry(String),

    #[error("Failed to launch application: {0}")]
    Launch(String),

    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

impl InstallerError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Network(_) => "NETWORK_ERROR",
            Self::GitHubApi { .. } => "GITHUB_API_ERROR",
            Self::NoCompatibleAsset(_) => "NO_COMPATIBLE_ASSET",
            Self::ChecksumMismatch { .. } => "CHECKSUM_MISMATCH",
            Self::InvalidChecksum(_) => "INVALID_CHECKSUM",
            Self::Archive(_) => "ARCHIVE_ERROR",
            Self::Install(_) => "INSTALL_ERROR",
            Self::Shortcut(_) => "SHORTCUT_ERROR",
            Self::Registry(_) => "REGISTRY_ERROR",
            Self::Launch(_) => "LAUNCH_ERROR",
            Self::InvalidPath(_) => "INVALID_PATH",
            Self::Io(_) => "IO_ERROR",
        }
    }
}

#[derive(Serialize)]
struct SerializedError<'a> {
    code: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<&'a str>,
}

impl Serialize for InstallerError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let payload = SerializedError {
            code: self.code(),
            message: self.to_string(),
            details: None,
        };
        payload.serialize(serializer)
    }
}
