use std::sync::Arc;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub instance_id: String,
    pub stage: String,
    pub current: usize,
    pub total: usize,
    pub current_file: String,
    pub bytes_downloaded: u64,
    pub done: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum LogLevel {
    INFO,
    WARN,
    ERROR,
    DEBUG,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleLogEvent {
    pub instance_id: String,
    pub stream: String,
    pub level: LogLevel,
    pub line: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum LaunchStateKind {
    Idle,
    Downloading,
    Running,
    Crashed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchState {
    pub state: LaunchStateKind,
    pub instance_id: Option<String>,
    pub message: Option<String>,
    pub exit_code: Option<i32>,
}

impl Default for LaunchState {
    fn default() -> Self {
        Self {
            state: LaunchStateKind::Idle,
            instance_id: None,
            message: None,
            exit_code: None,
        }
    }
}

pub type ProgressSink = Arc<dyn Fn(DownloadProgressEvent) + Send + Sync>;
pub type ConsoleSink = Arc<dyn Fn(ConsoleLogEvent) + Send + Sync>;
pub type StateSink = Arc<dyn Fn(LaunchState) + Send + Sync>;

pub fn noop_progress_sink() -> ProgressSink {
    Arc::new(|_| {})
}
