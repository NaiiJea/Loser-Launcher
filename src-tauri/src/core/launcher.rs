use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use chrono::Local;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::core::auth::{AccountType, AuthenticatedSession};
use crate::core::downloader::ResolvedLaunchBundle;
use crate::core::events::{
    ConsoleLogEvent, ConsoleSink, LaunchState, LaunchStateKind, LogLevel, StateSink,
};
use crate::core::instances::Instance;
use crate::error::{LauncherError, LauncherResult};

const LAUNCHER_VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn classpath_separator() -> &'static str {
    if cfg!(target_os = "windows") {
        ";"
    } else {
        ":"
    }
}

pub struct LaunchCommandParts {
    pub args: Vec<String>,
    pub working_dir: String,
}

fn substitute_vars(template: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        let token = format!("${{{k}}}");
        out = out.replace(&token, v);
    }
    out
}

fn redact_flag_values(input: &str, flag: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    while let Some(rel) = out[search_from..].find(flag) {
        let idx = search_from + rel;
        let after_flag = idx + flag.len();
        if after_flag >= out.len() {
            break;
        }
        let rest = &out[after_flag..];
        let val_offset = if rest.starts_with('=') {
            1
        } else {
            let ws_len = rest.len() - rest.trim_start().len();
            if ws_len == 0 {
                search_from = after_flag;
                continue;
            }
            ws_len
        };
        let mut val_start = after_flag + val_offset;
        if val_start >= out.len() {
            break;
        }
        if out[val_start..].starts_with('"') || out[val_start..].starts_with('\'') {
            val_start += 1;
        }
        if val_start >= out.len() {
            break;
        }
        let val_rest = &out[val_start..];
        if val_rest.starts_with("[REDACTED]") {
            search_from = val_start + "[REDACTED]".len();
            continue;
        }
        let val_len = val_rest
            .find(|c: char| {
                c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | '}' | ']' | ')')
            })
            .unwrap_or(val_rest.len());
        if val_len > 0 {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start;
        }
    }
    out
}

fn redact_bearer_tokens(input: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    loop {
        let lower = out[search_from..].to_ascii_lowercase();
        let Some(rel) = lower.find("bearer ") else {
            break;
        };
        let after = search_from + rel + "bearer ".len();
        let rest = &out[after..];
        let ws_len = rest.len() - rest.trim_start().len();
        let mut val_start = after + ws_len;
        if val_start >= out.len() {
            break;
        }
        if out[val_start..].starts_with('"') || out[val_start..].starts_with('\'') {
            val_start += 1;
        }
        if val_start >= out.len() {
            break;
        }
        let val_rest = &out[val_start..];
        if val_rest.starts_with("[REDACTED]") {
            search_from = val_start + "[REDACTED]".len();
            continue;
        }
        let val_len = val_rest
            .find(|c: char| {
                c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | '}' | ']' | ')')
            })
            .unwrap_or(val_rest.len());
        if val_len > 0 {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start;
        }
    }
    out
}

fn redact_key_value_tokens(input: &str) -> String {
    const KEYS: &[&str] = &[
        "access_token",
        "accesstoken",
        "refresh_token",
        "refreshtoken",
        "id_token",
        "x-access-token",
    ];
    let mut out = input.to_string();
    for key in KEYS {
        let mut search_from = 0usize;
        loop {
            let lower = out[search_from..].to_ascii_lowercase();
            let Some(rel) = lower.find(key) else {
                break;
            };
            let key_start = search_from + rel;
            let key_end = key_start + key.len();
            // Ensure key is not part of a longer identifier
            let prev_is_ident = out[..key_start]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
            if prev_is_ident {
                search_from = key_end;
                continue;
            }
            let rest = &out[key_end..];
            let mut cursor = key_end;
            // Allow optional closing quote (JSON: "access_token": "...")
            if rest.starts_with('"') || rest.starts_with('\'') {
                cursor += 1;
            }
            let after_quote = &out[cursor..];
            let ws1 = after_quote.len() - after_quote.trim_start().len();
            cursor += ws1;
            let sep_rest = &out[cursor..];
            if !sep_rest.starts_with('=') && !sep_rest.starts_with(':') {
                search_from = key_end;
                continue;
            }
            cursor += 1;
            let after_sep = &out[cursor..];
            let ws2 = after_sep.len() - after_sep.trim_start().len();
            cursor += ws2;
            if out[cursor..].starts_with('"') || out[cursor..].starts_with('\'') {
                cursor += 1;
            }
            if cursor >= out.len() {
                break;
            }
            let val_rest = &out[cursor..];
            if val_rest.starts_with("[REDACTED]") {
                search_from = cursor + "[REDACTED]".len();
                continue;
            }
            let val_len = val_rest
                .find(|c: char| {
                    c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | '&' | '}' | ']' | ')')
                })
                .unwrap_or(val_rest.len());
            if val_len > 0 {
                out.replace_range(cursor..cursor + val_len, "[REDACTED]");
                search_from = cursor + "[REDACTED]".len();
            } else {
                search_from = cursor;
            }
        }
    }
    out
}

fn redact_token_colon_values(input: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    loop {
        let lower = out[search_from..].to_ascii_lowercase();
        let Some(rel) = lower.find("token:") else {
            break;
        };
        let start = search_from + rel;
        let prev_is_ident = out[..start]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        if prev_is_ident {
            search_from = start + "token:".len();
            continue;
        }
        let val_start = start + "token:".len();
        if val_start >= out.len() {
            break;
        }
        let val_rest = &out[val_start..];
        if val_rest.starts_with("[REDACTED]") {
            search_from = val_start + "[REDACTED]".len();
            continue;
        }
        let val_len = val_rest
            .find(|c: char| {
                c.is_whitespace() || matches!(c, ':' | '"' | '\'' | ',' | ';' | '&' | '}' | ']')
            })
            .unwrap_or(val_rest.len());
        if val_len > 0 {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start;
        }
    }
    out
}

fn is_jwt_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_'
}

fn redact_jwt_tokens(input: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    while let Some(rel) = out[search_from..].find("eyJ") {
        let start = search_from + rel;
        let bytes = out.as_bytes();
        let mut i = start;
        let mut dots = 0usize;
        let mut seg_len = 0usize;
        let mut seg_lens = [0usize; 3];
        while i < bytes.len() {
            let b = bytes[i];
            if is_jwt_char(b) {
                seg_len += 1;
                i += 1;
            } else if b == b'.' && dots < 2 && seg_len >= 6 {
                seg_lens[dots] = seg_len;
                dots += 1;
                seg_len = 0;
                i += 1;
            } else {
                break;
            }
        }
        if dots == 2 && seg_len >= 6 && seg_lens[0] >= 6 && seg_lens[1] >= 6 {
            out.replace_range(start..i, "[REDACTED]");
            search_from = start + "[REDACTED]".len();
        } else {
            search_from = start + 3;
        }
    }
    out
}

fn is_forbidden_windows_user_char(c: char) -> bool {
    matches!(
        c,
        '\\' | '/'
            | ':'
            | '*'
            | '?'
            | '"'
            | '\''
            | '<'
            | '>'
            | '|'
            | ','
            | ';'
            | ')'
            | ']'
            | '}'
            | '\r'
            | '\n'
            | '\t'
    )
}

fn redact_path_segment_after(
    input: &str,
    prefix: &str,
    case_insensitive: bool,
    allow_spaces_before_sep: Option<char>,
) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    loop {
        let rel = if case_insensitive {
            out[search_from..]
                .to_ascii_lowercase()
                .find(&prefix.to_ascii_lowercase())
        } else {
            out[search_from..].find(prefix)
        };
        let Some(rel) = rel else {
            break;
        };
        let prefix_start = search_from + rel;
        let val_start = prefix_start + prefix.len();
        if val_start >= out.len() {
            break;
        }
        let val_rest = &out[val_start..];
        if val_rest.starts_with("[REDACTED]") {
            search_from = val_start + "[REDACTED]".len();
            continue;
        }

        let val_len = if let Some(sep) = allow_spaces_before_sep {
            let sep_match = val_rest.find(sep).and_then(|sep_idx| {
                let candidate = &val_rest[..sep_idx];
                if !candidate.is_empty()
                    && candidate.len() <= 128
                    && !candidate.starts_with(char::is_whitespace)
                    && !candidate.ends_with(char::is_whitespace)
                    && !candidate.chars().any(is_forbidden_windows_user_char)
                {
                    Some(sep_idx)
                } else {
                    None
                }
            });

            let quoted_match = if sep_match.is_none() && prefix_start >= 2 {
                let bytes = out.as_bytes();
                let drive = bytes[prefix_start - 1];
                let quote = bytes[prefix_start - 2] as char;
                if drive.is_ascii_alphabetic() && (quote == '"' || quote == '\'') {
                    val_rest.find(quote).and_then(|q_idx| {
                        let candidate = &val_rest[..q_idx];
                        if !candidate.is_empty()
                            && candidate.len() <= 128
                            && !candidate.starts_with(char::is_whitespace)
                            && !candidate.ends_with(char::is_whitespace)
                            && !candidate.chars().any(is_forbidden_windows_user_char)
                        {
                            Some(q_idx)
                        } else {
                            None
                        }
                    })
                } else {
                    None
                }
            } else {
                None
            };

            sep_match.or(quoted_match).unwrap_or_else(|| {
                val_rest
                    .find(|c: char| {
                        c.is_whitespace()
                            || matches!(
                                c,
                                '/' | '\\' | '"' | '\'' | ',' | ';' | ':' | ')' | ']' | '}'
                            )
                    })
                    .unwrap_or(val_rest.len())
            })
        } else {
            val_rest
                .find(|c: char| {
                    c.is_whitespace()
                        || matches!(
                            c,
                            '/' | '\\' | '"' | '\'' | ',' | ';' | ':' | ')' | ']' | '}'
                        )
                })
                .unwrap_or(val_rest.len())
        };

        if val_len > 0 {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start;
        }
    }
    out
}

fn redact_sensitive_paths(input: &str) -> String {
    let mut out = input.to_string();
    // Windows user profile paths: C:\Users\<name>\... and C:/Users/<name>/...
    out = redact_path_segment_after(&out, ":\\Users\\", true, Some('\\'));
    out = redact_path_segment_after(&out, ":/Users/", true, Some('/'));
    // macOS and Linux home directories
    out = redact_path_segment_after(&out, "/Users/", false, None);
    out = redact_path_segment_after(&out, "/home/", false, None);
    out
}

fn redact_connecting_to(input: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    loop {
        let lower = out[search_from..].to_ascii_lowercase();
        let Some(rel) = lower.find("connecting to ") else {
            break;
        };
        let start = search_from + rel;
        let prev_is_ident = out[..start]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        if prev_is_ident {
            search_from = start + "connecting to ".len();
            continue;
        }
        let after = start + "connecting to ".len();
        let rest = &out[after..];
        let ws_len = rest.len() - rest.trim_start().len();
        let val_start = after + ws_len;
        if val_start >= out.len() {
            break;
        }
        let val_rest = &out[val_start..];
        if val_rest.starts_with("[REDACTED]") {
            search_from = val_start + "[REDACTED]".len();
            continue;
        }
        let val_len = if val_rest.starts_with('[') {
            if let Some(close) = val_rest.find(']') {
                let mut end = close + 1;
                if val_rest[end..].starts_with(':') {
                    let port_len = val_rest[end + 1..]
                        .bytes()
                        .take_while(|b| b.is_ascii_digit())
                        .count();
                    if port_len > 0 {
                        end += 1 + port_len;
                    }
                }
                end
            } else {
                val_rest
                    .find(|c: char| {
                        c.is_whitespace() || matches!(c, ',' | ';' | '"' | '\'' | ')' | '}')
                    })
                    .unwrap_or(val_rest.len())
            }
        } else {
            val_rest
                .find(|c: char| {
                    c.is_whitespace()
                        || matches!(
                            c,
                            ',' | ';' | '"' | '\'' | '(' | ')' | '[' | ']' | '{' | '}'
                        )
                })
                .unwrap_or(val_rest.len())
        };
        if val_len > 0 {
            out.replace_range(val_start..val_start + val_len, "[REDACTED]");
            search_from = val_start + "[REDACTED]".len();
        } else {
            search_from = val_start;
        }
    }
    out
}

fn redact_bracketed_ipv6_ports(input: &str) -> String {
    let mut out = input.to_string();
    let mut search_from = 0usize;
    while let Some(rel) = out[search_from..].find('[') {
        let start = search_from + rel;
        let rest = &out[start + 1..];
        let Some(close_rel) = rest.find(']') else {
            break;
        };
        let inner = &rest[..close_rel];
        let after_bracket = start + 1 + close_rel + 1;
        if inner.contains(':')
            && inner.parse::<std::net::Ipv6Addr>().is_ok()
            && out[after_bracket..].starts_with(':')
        {
            let port_start = after_bracket + 1;
            let port_len = out[port_start..]
                .bytes()
                .take_while(|b| b.is_ascii_digit())
                .count();
            let port_end = port_start + port_len;
            let next_is_word = out[port_end..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '.');
            if (1..=5).contains(&port_len) && !next_is_word {
                out.replace_range(start..port_end, "[REDACTED]");
                search_from = start + "[REDACTED]".len();
                continue;
            }
        }
        search_from = start + 1;
    }
    out
}

fn redact_ipv4_ports(input: &str) -> String {
    let mut out = input.to_string();
    let mut i = 0usize;
    while i < out.len() {
        let bytes = out.as_bytes();
        if !bytes[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let prev_is_ident_or_dot = out[..i]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric() || c == '.');
        if prev_is_ident_or_dot {
            i += 1;
            continue;
        }
        let mut cursor = i;
        let mut valid_ipv4 = true;
        for octet_idx in 0..4 {
            let dig_start = cursor;
            while cursor < bytes.len() && bytes[cursor].is_ascii_digit() {
                cursor += 1;
            }
            let dig_len = cursor - dig_start;
            if !(1..=3).contains(&dig_len) {
                valid_ipv4 = false;
                break;
            }
            let Ok(val) = out[dig_start..cursor].parse::<u16>() else {
                valid_ipv4 = false;
                break;
            };
            if val > 255 {
                valid_ipv4 = false;
                break;
            }
            if octet_idx < 3 {
                if cursor < bytes.len() && bytes[cursor] == b'.' {
                    cursor += 1;
                } else {
                    valid_ipv4 = false;
                    break;
                }
            }
        }
        if valid_ipv4 && cursor < bytes.len() && bytes[cursor] == b':' {
            let port_start = cursor + 1;
            let mut port_end = port_start;
            while port_end < bytes.len() && bytes[port_end].is_ascii_digit() {
                port_end += 1;
            }
            let port_len = port_end - port_start;
            let next_is_word = out[port_end..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == '.');
            if (1..=5).contains(&port_len) && !next_is_word {
                out.replace_range(i..port_end, "[REDACTED]");
                i += "[REDACTED]".len();
                continue;
            }
        }
        i += 1;
    }
    out
}

fn redact_server_endpoints(input: &str) -> String {
    let out = redact_connecting_to(input);
    let out = redact_bracketed_ipv6_ports(&out);
    redact_ipv4_ports(&out)
}

/// Redact sensitive secrets (access tokens, `--accessToken`, `Bearer` headers,
/// JWTs, server endpoints/IPs, and user home paths) from log lines before storing,
/// copying, or exporting.
pub fn redact_secrets(line: &str, secrets: &[String]) -> String {
    let mut out = line.to_string();
    for secret in secrets {
        if secret.len() >= 6 && secret != "0" && out.contains(secret.as_str()) {
            out = out.replace(secret.as_str(), "[REDACTED]");
        }
    }
    out = redact_flag_values(&out, "--accessToken");
    out = redact_flag_values(&out, "--session");
    out = redact_flag_values(&out, "--quickPlayMultiplayer");
    out = redact_flag_values(&out, "--server");
    out = redact_bearer_tokens(&out);
    out = redact_key_value_tokens(&out);
    out = redact_token_colon_values(&out);
    out = redact_jwt_tokens(&out);
    out = redact_server_endpoints(&out);
    out = redact_sensitive_paths(&out);
    out
}

/// Redact a multi-line console log payload line-by-line before exporting.
pub fn redact_log_text(text: &str) -> String {
    text.split('\n')
        .map(|line| redact_secrets(line, &[]))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Validate launch inputs before spawning Java so missing runtimes or malformed
/// profiles fail with clear, actionable errors instead of opaque OS spawn errors.
pub fn validate_launch_inputs(
    java_path: &str,
    instance: &Instance,
    bundle: &ResolvedLaunchBundle,
    session: &AuthenticatedSession,
) -> LauncherResult<()> {
    let trimmed_java = java_path.trim();
    if trimmed_java.is_empty() {
        return Err(LauncherError::Java(
            "Java executable path is missing. Select a valid Java runtime in Settings or switch to Auto."
                .into(),
        ));
    }
    if trimmed_java.contains(['\0', '\r', '\n']) {
        return Err(LauncherError::InvalidInput(
            "Java executable path contains invalid control characters.".into(),
        ));
    }
    let jp = Path::new(trimmed_java);
    if jp.is_dir() {
        return Err(LauncherError::Java(format!(
            "Java path '{trimmed_java}' is a directory, not an executable. Point to bin/java or bin/java.exe."
        )));
    }
    if (jp.is_absolute() || trimmed_java.contains('/') || trimmed_java.contains('\\'))
        && !jp.exists()
    {
        return Err(LauncherError::Java(format!(
            "Java executable not found at '{trimmed_java}'. Verify your Java runtime in Settings or switch to Auto."
        )));
    }

    if instance.name.trim().is_empty() {
        return Err(LauncherError::InvalidInput(
            "Instance profile name cannot be empty.".into(),
        ));
    }
    if instance.mc_version.trim().is_empty() {
        return Err(LauncherError::InvalidInput(format!(
            "Instance '{}' is missing a Minecraft version.",
            instance.name
        )));
    }
    if instance.game_dir.trim().is_empty() {
        return Err(LauncherError::InvalidInput(format!(
            "Instance '{}' is missing a game directory path.",
            instance.name
        )));
    }
    if Path::new(instance.game_dir.trim()).is_file() {
        return Err(LauncherError::InvalidInput(format!(
            "Game directory '{}' for instance '{}' is a file, not a directory.",
            instance.game_dir, instance.name
        )));
    }
    if instance.ram_min_mb == 0 || instance.ram_max_mb == 0 {
        return Err(LauncherError::InvalidInput(format!(
            "Instance '{}' has invalid memory settings ({} MB min / {} MB max). Configure at least 512 MB.",
            instance.name, instance.ram_min_mb, instance.ram_max_mb
        )));
    }
    if instance.ram_min_mb > instance.ram_max_mb {
        return Err(LauncherError::InvalidInput(format!(
            "Instance '{}' has invalid memory settings: minimum RAM ({} MB) exceeds maximum RAM ({} MB).",
            instance.name, instance.ram_min_mb, instance.ram_max_mb
        )));
    }
    if instance.width.is_some_and(|w| w == 0) || instance.height.is_some_and(|h| h == 0) {
        return Err(LauncherError::InvalidInput(format!(
            "Instance '{}' has invalid window dimensions; width and height must be greater than zero.",
            instance.name
        )));
    }

    if bundle.main_class.trim().is_empty() {
        return Err(LauncherError::InvalidInput(format!(
            "Launch profile for '{}' is missing a main class.",
            instance.name
        )));
    }
    if bundle.classpath.is_empty() {
        return Err(LauncherError::InvalidInput(format!(
            "Launch profile for '{}' has an empty classpath.",
            instance.name
        )));
    }
    if session.username.trim().is_empty() {
        return Err(LauncherError::InvalidInput(
            "Active account profile is missing a username.".into(),
        ));
    }
    Ok(())
}

fn is_valid_quick_connect_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && !host.starts_with('-')
        && !host.starts_with('.')
        && !host.ends_with('.')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// Parse an optional quick-connect server address (`host`, `host:port`, or `[ipv6]:port`)
/// into `(host, optional_port)` for Minecraft's quick-connect launch flags.
pub fn parse_quick_connect_server(raw: &str) -> Option<(String, Option<u16>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix('[') {
        let end = rest.find(']')?;
        let host = rest[..end].trim();
        if host.is_empty() || host.parse::<std::net::Ipv6Addr>().is_err() {
            return None;
        }
        let after = &rest[end + 1..];
        let port = if let Some(port_str) = after.strip_prefix(':') {
            let p = port_str.parse::<u16>().ok()?;
            if p == 0 {
                return None;
            }
            Some(p)
        } else if after.is_empty() {
            None
        } else {
            return None;
        };
        return Some((host.to_string(), port));
    }

    if let Some((host, port_str)) = trimmed.split_once(':') {
        if port_str.contains(':') {
            // Unbracketed IPv6 literal — must parse strictly as IPv6
            if trimmed.parse::<std::net::Ipv6Addr>().is_err() {
                return None;
            }
            return Some((trimmed.to_string(), None));
        }
        let host = host.trim();
        if !is_valid_quick_connect_host(host) {
            return None;
        }
        let p = port_str.parse::<u16>().ok()?;
        if p == 0 {
            return None;
        }
        return Some((host.to_string(), Some(p)));
    }

    if !is_valid_quick_connect_host(trimmed) {
        return None;
    }
    Some((trimmed.to_string(), None))
}

/// Returns true when the Minecraft version uses `--quickPlayMultiplayer` (1.20+ / 23w14a+)
/// instead of the legacy `--server` / `--port` launch arguments.
pub fn supports_quick_play_multiplayer(mc_version: &str) -> bool {
    let trimmed = mc_version.trim();
    if trimmed.is_empty() {
        return false;
    }

    // Handle snapshot format `<yy>w<ww><letter>` (e.g. `23w14a`, `24w14a`).
    if let Some((yy_str, rest)) = trimmed.split_once('w') {
        if yy_str.len() == 2 && yy_str.chars().all(|c| c.is_ascii_digit()) {
            let ww_digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let (Ok(yy), Ok(ww)) = (yy_str.parse::<u32>(), ww_digits.parse::<u32>()) {
                return yy >= 24 || (yy == 23 && ww >= 14);
            }
        }
    }

    // Handle standard dot versions (`1.20`, `1.20.4`, `1.20-pre1`, `26.4.1`).
    let mut parts = trimmed.split('.');
    let major_digits: String = parts
        .next()
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    let minor_digits: String = parts
        .next()
        .unwrap_or("0")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();

    if major_digits.is_empty() {
        return false;
    }
    let Ok(major) = major_digits.parse::<u32>() else {
        return false;
    };
    let minor = minor_digits.parse::<u32>().unwrap_or(0);
    major >= 2 || (major == 1 && minor >= 20)
}

fn format_quick_play_address(host: &str, port: Option<u16>) -> String {
    if host.contains(':') {
        match port {
            Some(p) => format!("[{host}]:{p}"),
            None => format!("[{host}]"),
        }
    } else {
        match port {
            Some(p) => format!("{host}:{p}"),
            None => host.to_string(),
        }
    }
}

/// Pure testable function that builds the full JVM + Minecraft command-line argument vector
/// for both legacy (1.8.9) and modern (1.13–2026) version manifests.
pub fn build_command_args(
    instance: &Instance,
    bundle: &ResolvedLaunchBundle,
    session: &AuthenticatedSession,
    cp_separator: &str,
) -> LaunchCommandParts {
    let cp_joined = bundle
        .classpath
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(cp_separator);
    let natives_str = bundle.natives_dir.to_string_lossy().to_string();
    let assets_str = bundle.assets_dir.to_string_lossy().to_string();
    let user_type = match session.account_type {
        AccountType::Microsoft => "msa",
        AccountType::Offline => "legacy",
    };

    let mut vars = HashMap::new();
    vars.insert("auth_player_name", session.username.clone());
    vars.insert("version_name", bundle.version_id.clone());
    vars.insert("game_directory", instance.game_dir.clone());
    vars.insert("assets_root", assets_str.clone());
    vars.insert("game_assets", assets_str);
    vars.insert("assets_index_name", bundle.asset_index_id.clone());
    vars.insert("auth_uuid", session.uuid.clone());
    vars.insert("auth_access_token", session.access_token.clone());
    vars.insert(
        "auth_session",
        format!("token:{}:{}", session.access_token, session.uuid),
    );
    vars.insert("user_type", user_type.to_string());
    vars.insert("user_properties", "{}".to_string());
    vars.insert("version_type", "release".to_string());
    vars.insert("natives_directory", natives_str.clone());
    vars.insert("launcher_name", "LoserLauncher".to_string());
    vars.insert("launcher_version", LAUNCHER_VERSION.to_string());
    vars.insert("classpath", cp_joined.clone());
    vars.insert("classpath_separator", cp_separator.to_string());
    vars.insert("clientid", "0".to_string());
    vars.insert("auth_xuid", session.xuid.clone());

    let mut args: Vec<String> = Vec::new();

    // 1. Memory allocation
    args.push(format!("-Xms{}M", instance.ram_min_mb));
    args.push(format!("-Xmx{}M", instance.ram_max_mb));

    // 2. User custom JVM args
    if !instance.jvm_args.trim().is_empty() {
        for token in instance.jvm_args.split_whitespace() {
            args.push(token.to_string());
        }
    }

    // 3. Modern JVM args or legacy natives + classpath
    if !bundle.modern_jvm_args.is_empty() {
        for raw in &bundle.modern_jvm_args {
            args.push(substitute_vars(raw, &vars));
        }
        // Ensure classpath is present if loader patch didn't include it
        if !args.iter().any(|a| a == "-cp" || a == "-classpath") {
            args.push("-cp".to_string());
            args.push(cp_joined);
        }
        if !args.iter().any(|a| a.starts_with("-Djava.library.path=")) {
            args.push(format!("-Djava.library.path={natives_str}"));
        }
    } else {
        args.push(format!("-Djava.library.path={natives_str}"));
        args.push("-Dminecraft.launcher.brand=LoserLauncher".to_string());
        args.push(format!("-Dminecraft.launcher.version={LAUNCHER_VERSION}"));
        args.push("-cp".to_string());
        args.push(cp_joined);
    }

    // 4. Main class
    args.push(bundle.main_class.clone());

    // 5. Game arguments (legacy string vs modern list, plus any loader-added extra game args)
    if let Some(legacy_str) = &bundle.legacy_minecraft_args {
        for token in legacy_str.split_whitespace() {
            args.push(substitute_vars(token, &vars));
        }
        for raw in &bundle.modern_game_args {
            args.push(substitute_vars(raw, &vars));
        }
    } else {
        for raw in &bundle.modern_game_args {
            args.push(substitute_vars(raw, &vars));
        }
    }

    // Optional window dimensions
    if let (Some(w), Some(h)) = (instance.width, instance.height) {
        if w > 0 && h > 0 && !args.iter().any(|a| a == "--width") {
            args.push("--width".to_string());
            args.push(w.to_string());
            args.push("--height".to_string());
            args.push(h.to_string());
        }
    }

    // Optional quick-connect server (`--quickPlayMultiplayer` for 1.20+, `--server`/`--port` for legacy)
    if let Some(raw_server) = instance.quick_connect_server.as_deref() {
        if !args
            .iter()
            .any(|a| a == "--server" || a == "--quickPlayMultiplayer")
        {
            if let Some((host, port)) = parse_quick_connect_server(raw_server) {
                if supports_quick_play_multiplayer(&instance.mc_version) {
                    args.push("--quickPlayMultiplayer".to_string());
                    args.push(format_quick_play_address(&host, port));
                } else {
                    args.push("--server".to_string());
                    args.push(host);
                    if let Some(port) = port {
                        args.push("--port".to_string());
                        args.push(port.to_string());
                    }
                }
            }
        }
    }

    LaunchCommandParts {
        args,
        working_dir: instance.game_dir.clone(),
    }
}

fn infer_log_level(line: &str, stream: &str) -> LogLevel {
    if stream == "stderr" {
        return LogLevel::ERROR;
    }
    let upper = line.to_uppercase();
    if upper.contains("/ERROR]") || upper.contains("[ERROR]") || upper.contains("EXCEPTION") {
        LogLevel::ERROR
    } else if upper.contains("/WARN]") || upper.contains("[WARN]") {
        LogLevel::WARN
    } else if upper.contains("/DEBUG]") || upper.contains("[DEBUG]") {
        LogLevel::DEBUG
    } else {
        LogLevel::INFO
    }
}

fn now_ts() -> String {
    Local::now().format("%H:%M:%S").to_string()
}

pub struct ProcessManager {
    state: Arc<Mutex<LaunchState>>,
    console_history: Arc<Mutex<Vec<ConsoleLogEvent>>>,
    child: Arc<Mutex<Option<(u64, Child)>>>,
    next_launch_id: AtomicU64,
}

impl Default for ProcessManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ProcessManager {
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(LaunchState::default())),
            console_history: Arc::new(Mutex::new(Vec::new())),
            child: Arc::new(Mutex::new(None)),
            next_launch_id: AtomicU64::new(0),
        }
    }

    pub async fn get_state(&self) -> LaunchState {
        self.state.lock().await.clone()
    }

    pub async fn get_history(&self) -> Vec<ConsoleLogEvent> {
        self.console_history.lock().await.clone()
    }

    pub async fn clear_history(&self) {
        self.console_history.lock().await.clear();
    }

    pub async fn set_state(&self, next: LaunchState, state_sink: &StateSink) {
        *self.state.lock().await = next.clone();
        state_sink(next);
    }

    /// Atomically reserve the launcher slot before downloading/spawning so
    /// double-clicks or parallel launch calls cannot race.
    pub async fn try_begin_launch(
        &self,
        instance_id: String,
        message: String,
        state_sink: &StateSink,
    ) -> LauncherResult<()> {
        if self.child.lock().await.is_some() {
            return Err(LauncherError::Process(
                "A Minecraft process is already running".into(),
            ));
        }
        let next = {
            let mut st = self.state.lock().await;
            if matches!(
                st.state,
                LaunchStateKind::Downloading | LaunchStateKind::Running
            ) {
                return Err(LauncherError::Process(
                    "Another launch is already in progress".into(),
                ));
            }
            let next = LaunchState {
                state: LaunchStateKind::Downloading,
                instance_id: Some(instance_id),
                message: Some(message),
                exit_code: None,
            };
            *st = next.clone();
            next
        };
        state_sink(next);
        Ok(())
    }

    pub async fn push_log(&self, event: ConsoleLogEvent, console_sink: &ConsoleSink) {
        {
            let mut hist = self.console_history.lock().await;
            hist.push(event.clone());
            if hist.len() > 2000 {
                let overflow = hist.len() - 2000;
                hist.drain(0..overflow);
            }
        }
        console_sink(event);
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn spawn_game(
        &self,
        java_path: &str,
        instance: &Instance,
        bundle: &ResolvedLaunchBundle,
        session: &AuthenticatedSession,
        console_sink: ConsoleSink,
        state_sink: StateSink,
        on_exit: Arc<dyn Fn() + Send + Sync>,
    ) -> LauncherResult<()> {
        if self.child.lock().await.is_some() {
            return Err(LauncherError::Process(
                "A Minecraft process is already running".into(),
            ));
        }

        validate_launch_inputs(java_path, instance, bundle, session)?;

        let cmd_parts = build_command_args(instance, bundle, session, classpath_separator());

        // Secrets to automatically redact from ALL streamed stdout/stderr/launcher logs.
        let mut secret_list = Vec::new();
        if !session.access_token.is_empty() && session.access_token != "0" {
            secret_list.push(session.access_token.clone());
        }
        let secrets = Arc::new(secret_list);

        let mut cmd = Command::new(java_path);
        cmd.args(&cmd_parts.args)
            .current_dir(&cmd_parts.working_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd.spawn().map_err(|e| {
            LauncherError::Process(format!("Failed to start Java at '{java_path}': {e}"))
        })?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let launch_id = self.next_launch_id.fetch_add(1, Ordering::Relaxed) + 1;
        *self.child.lock().await = Some((launch_id, child));

        let mode_label = match session.account_type {
            AccountType::Microsoft => "Online (msa)",
            AccountType::Offline => "Offline",
        };

        self.set_state(
            LaunchState {
                state: LaunchStateKind::Running,
                instance_id: Some(instance.id.clone()),
                message: Some(format!(
                    "Running {} ({})",
                    instance.name, instance.mc_version
                )),
                exit_code: None,
            },
            &state_sink,
        )
        .await;

        let launch_line = redact_secrets(
            &format!(
                "[Loser Launcher] Spawned {} as {} [{}] with Java ({java_path})",
                bundle.main_class, session.username, mode_label
            ),
            &secrets,
        );

        self.push_log(
            ConsoleLogEvent {
                instance_id: instance.id.clone(),
                stream: "launcher".into(),
                level: LogLevel::INFO,
                line: launch_line,
                timestamp: now_ts(),
            },
            &console_sink,
        )
        .await;

        // Stream stdout (redacted)
        if let Some(out) = stdout {
            let history = self.console_history.clone();
            let sink = console_sink.clone();
            let inst_id = instance.id.clone();
            let secrets_ref = secrets.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(out).lines();
                while let Ok(Some(raw_line)) = lines.next_line().await {
                    let line = redact_secrets(&raw_line, &secrets_ref);
                    let ev = ConsoleLogEvent {
                        instance_id: inst_id.clone(),
                        stream: "stdout".into(),
                        level: infer_log_level(&line, "stdout"),
                        line,
                        timestamp: now_ts(),
                    };
                    let mut h = history.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        let overflow = h.len() - 2000;
                        h.drain(0..overflow);
                    }
                    drop(h);
                    sink(ev);
                }
            });
        }

        // Stream stderr (redacted)
        if let Some(err) = stderr {
            let history = self.console_history.clone();
            let sink = console_sink.clone();
            let inst_id = instance.id.clone();
            let secrets_ref = secrets.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(err).lines();
                while let Ok(Some(raw_line)) = lines.next_line().await {
                    let line = redact_secrets(&raw_line, &secrets_ref);
                    let ev = ConsoleLogEvent {
                        instance_id: inst_id.clone(),
                        stream: "stderr".into(),
                        level: infer_log_level(&line, "stderr"),
                        line,
                        timestamp: now_ts(),
                    };
                    let mut h = history.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        let overflow = h.len() - 2000;
                        h.drain(0..overflow);
                    }
                    drop(h);
                    sink(ev);
                }
            });
        }

        // Background exit watcher
        let child_arc = self.child.clone();
        let state_arc = self.state.clone();
        let history_arc = self.console_history.clone();
        let inst_id = instance.id.clone();
        let inst_name = instance.name.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                let wait_outcome = {
                    let mut guard = child_arc.lock().await;
                    match guard.as_mut() {
                        Some((id, c)) if *id == launch_id => match c.try_wait() {
                            Ok(Some(status)) => {
                                *guard = None;
                                Some(Ok(status))
                            }
                            Ok(None) => None,
                            Err(err) => {
                                *guard = None;
                                Some(Err(err))
                            }
                        },
                        _ => return,
                    }
                };

                if let Some(outcome) = wait_outcome {
                    let (next_state, ev) = match outcome {
                        Ok(status) => {
                            let code = status.code();
                            let crashed = !status.success();
                            let st = LaunchState {
                                state: if crashed {
                                    LaunchStateKind::Crashed
                                } else {
                                    LaunchStateKind::Idle
                                },
                                instance_id: if crashed { Some(inst_id.clone()) } else { None },
                                message: Some(if crashed {
                                    format!("{inst_name} crashed (exit code {code:?})")
                                } else {
                                    format!("{inst_name} exited cleanly")
                                }),
                                exit_code: code,
                            };
                            let log = ConsoleLogEvent {
                                instance_id: inst_id.clone(),
                                stream: "launcher".into(),
                                level: if crashed {
                                    LogLevel::ERROR
                                } else {
                                    LogLevel::INFO
                                },
                                line: format!("[Loser Launcher] Process exited with code {code:?}"),
                                timestamp: now_ts(),
                            };
                            (st, log)
                        }
                        Err(err) => {
                            let st = LaunchState {
                                state: LaunchStateKind::Idle,
                                instance_id: None,
                                message: Some(format!("Lost track of {inst_name} process: {err}")),
                                exit_code: None,
                            };
                            let log = ConsoleLogEvent {
                                instance_id: inst_id.clone(),
                                stream: "launcher".into(),
                                level: LogLevel::ERROR,
                                line: format!("[Loser Launcher] Process wait error: {err}"),
                                timestamp: now_ts(),
                            };
                            (st, log)
                        }
                    };

                    *state_arc.lock().await = next_state.clone();
                    state_sink(next_state);

                    let mut h = history_arc.lock().await;
                    h.push(ev.clone());
                    if h.len() > 2000 {
                        let overflow = h.len() - 2000;
                        h.drain(0..overflow);
                    }
                    drop(h);
                    console_sink(ev);
                    on_exit();
                    return;
                }
            }
        });

        Ok(())
    }

    pub async fn kill(
        &self,
        console_sink: &ConsoleSink,
        state_sink: &StateSink,
    ) -> LauncherResult<()> {
        let mut child_opt = self.child.lock().await.take();
        if let Some((_, mut child)) = child_opt.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
            let next = LaunchState {
                state: LaunchStateKind::Idle,
                instance_id: None,
                message: Some("Process stopped by user".into()),
                exit_code: Some(0),
            };
            self.set_state(next, state_sink).await;
            self.push_log(
                ConsoleLogEvent {
                    instance_id: "launcher".into(),
                    stream: "launcher".into(),
                    level: LogLevel::WARN,
                    line: "[Loser Launcher] Process terminated by user.".into(),
                    timestamp: now_ts(),
                },
                console_sink,
            )
            .await;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::loaders::ModLoaderKind;
    use std::path::PathBuf;

    fn offline_session() -> AuthenticatedSession {
        AuthenticatedSession {
            username: "LoserDev".into(),
            uuid: "00000000-0000-3000-8000-000000000001".into(),
            access_token: "0".into(),
            xuid: "0".into(),
            account_type: AccountType::Offline,
        }
    }

    fn ms_session() -> AuthenticatedSession {
        AuthenticatedSession {
            username: "NaiiJea".into(),
            uuid: "12345678-1234-4234-8234-123456789abc".into(),
            access_token: "eyJhbGciOiJSUzI1NiJ9.REAL_SECRET_JWT_PAYLOAD.sig".into(),
            xuid: "2535499999999999".into(),
            account_type: AccountType::Microsoft,
        }
    }

    fn sample_instance(mc: &str) -> Instance {
        Instance {
            id: "i1".into(),
            name: "Test".into(),
            mc_version: mc.into(),
            loader: ModLoaderKind::Vanilla,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 4096,
            jvm_args: "-XX:+UseG1GC".into(),
            game_dir: "/games/test".into(),
            width: Some(1280),
            height: Some(720),
            last_played: None,
            created_at: "".into(),
            mod_count: 0,
            signature_pack_id: None,
            total_playtime_secs: 0,
            java_major_override: None,
            java_path_override: None,
            quick_connect_server: None,
        }
    }

    #[test]
    fn builds_legacy_1_8_9_args_cleanly() {
        let inst = sample_instance("1.8.9");
        let bundle = ResolvedLaunchBundle {
            main_class: "net.minecraft.client.main.Main".into(),
            version_id: "1.8.9".into(),
            asset_index_id: "1.8".into(),
            assets_dir: PathBuf::from("/meta/assets"),
            natives_dir: PathBuf::from("/games/test/natives"),
            classpath: vec![
                PathBuf::from("/libs/a.jar"),
                PathBuf::from("/versions/1.8.9.jar"),
            ],
            java_major_version: 8,
            legacy_minecraft_args: Some(
                "--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userType ${user_type}"
                    .into(),
            ),
            modern_game_args: vec![],
            modern_jvm_args: vec![],
        };

        let built = build_command_args(&inst, &bundle, &offline_session(), ":");
        assert!(built.args.contains(&"-Xms1024M".to_string()));
        assert!(built.args.contains(&"-Xmx4096M".to_string()));
        assert!(built
            .args
            .contains(&"-Djava.library.path=/games/test/natives".to_string()));
        assert!(built
            .args
            .contains(&"/libs/a.jar:/versions/1.8.9.jar".to_string()));
        assert!(built.args.contains(&"LoserDev".to_string()));
        assert!(built.args.contains(&"legacy".to_string()));
        assert!(!built.args.iter().any(|a| a.contains("${")));
    }

    #[test]
    fn builds_modern_1_21_args_with_msa_session() {
        let inst = sample_instance("1.21.4");
        let session = ms_session();
        let bundle = ResolvedLaunchBundle {
            main_class: "net.fabricmc.loader.impl.launch.knot.KnotClient".into(),
            version_id: "1.21.4".into(),
            asset_index_id: "19".into(),
            assets_dir: PathBuf::from("/meta/assets"),
            natives_dir: PathBuf::from("/games/test/natives"),
            classpath: vec![
                PathBuf::from("/libs/fabric.jar"),
                PathBuf::from("/versions/1.21.4.jar"),
            ],
            java_major_version: 21,
            legacy_minecraft_args: None,
            modern_game_args: vec![
                "--username".into(),
                "${auth_player_name}".into(),
                "--uuid".into(),
                "${auth_uuid}".into(),
                "--accessToken".into(),
                "${auth_access_token}".into(),
                "--userType".into(),
                "${user_type}".into(),
                "--xuid".into(),
                "${auth_xuid}".into(),
            ],
            modern_jvm_args: vec![
                "-Djava.library.path=${natives_directory}".into(),
                "-cp".into(),
                "${classpath}".into(),
            ],
        };

        let built = build_command_args(&inst, &bundle, &session, ";");
        assert!(built
            .args
            .contains(&"/libs/fabric.jar;/versions/1.21.4.jar".to_string()));
        assert!(built.args.contains(&"NaiiJea".to_string()));
        assert!(built.args.contains(&"msa".to_string()));
        assert!(built.args.contains(&session.uuid));
        assert!(built.args.contains(&session.access_token));
        assert!(built.args.contains(&session.xuid));
        assert!(!built.args.iter().any(|a| a.contains("${")));
    }

    #[test]
    fn redacts_tokens_flags_and_bearer_headers() {
        let secret = "eyJhbGciOiJSUzI1NiJ9.REAL_SECRET_JWT_PAYLOAD.sig".to_string();
        let line = format!("Debug dump: token={secret} ok");
        assert_eq!(
            redact_secrets(&line, std::slice::from_ref(&secret)),
            "Debug dump: token=[REDACTED] ok"
        );

        let flag_line = "Args: --accessToken secret_one --userType msa --accessToken=secret_two";
        assert_eq!(
            redact_secrets(flag_line, &[]),
            "Args: --accessToken [REDACTED] --userType msa --accessToken=[REDACTED]"
        );

        let bearer_line = "Header: Authorization: Bearer eyJhbGciOi.abc.def, status=401";
        assert_eq!(
            redact_secrets(bearer_line, &[]),
            "Header: Authorization: Bearer [REDACTED], status=401"
        );

        let kv_line = r#"{"access_token": "tok_secret_12345", "refreshToken": "ref_999"}"#;
        assert_eq!(
            redact_secrets(kv_line, &[]),
            r#"{"access_token": "[REDACTED]", "refreshToken": "[REDACTED]"}"#
        );

        let jwt_line = "Payload eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c done";
        assert_eq!(redact_secrets(jwt_line, &[]), "Payload [REDACTED] done");

        let paths_line = r"Using Java at C:\Users\Kiyuri\AppData\Local\LoserLauncher and /home/alice/.minecraft and /Users/bob/Library";
        assert_eq!(
            redact_secrets(paths_line, &[]),
            r"Using Java at C:\Users\[REDACTED]\AppData\Local\LoserLauncher and /home/[REDACTED]/.minecraft and /Users/[REDACTED]/Library"
        );

        let clean = "[Render thread/INFO]: Setting user: Steve";
        assert_eq!(redact_secrets(clean, &[secret]), clean);

        let quoted_bearer = r#"Header: Authorization: Bearer "secret_quoted_123""#;
        assert_eq!(
            redact_secrets(quoted_bearer, &[]),
            r#"Header: Authorization: Bearer "[REDACTED]""#
        );

        let bracketed_flag = "[--accessToken secret_abc]";
        assert_eq!(
            redact_secrets(bracketed_flag, &[]),
            "[--accessToken [REDACTED]]"
        );

        let already_redacted = r#"Authorization: Bearer "[REDACTED]""#;
        assert_eq!(redact_secrets(already_redacted, &[]), already_redacted);
    }

    #[test]
    fn redacts_server_ips_and_quick_connect_flags_without_touching_versions() {
        assert_eq!(
            redact_secrets("--quickPlayMultiplayer play.example.com:25565", &[]),
            "--quickPlayMultiplayer [REDACTED]"
        );
        assert_eq!(
            redact_secrets("--server 203.0.113.42 --port 25565", &[]),
            "--server [REDACTED] --port 25565"
        );
        assert_eq!(
            redact_secrets(
                "[Render thread/INFO]: Connecting to play.private.net, 25565",
                &[]
            ),
            "[Render thread/INFO]: Connecting to [REDACTED], 25565"
        );
        assert_eq!(
            redact_secrets("Connecting to 203.0.113.42, 25565", &[]),
            "Connecting to [REDACTED], 25565"
        );
        assert_eq!(
            redact_secrets("Couldn't connect to /203.0.113.42:25565", &[]),
            "Couldn't connect to /[REDACTED]"
        );
        assert_eq!(
            redact_secrets("Endpoint [2001:db8::1]:25565 unreachable", &[]),
            "Endpoint [REDACTED] unreachable"
        );
        let versions = "Starting Minecraft 1.21.4 with Java 21.0.5 (legacy 1.8.0_432) at 12:00:01";
        assert_eq!(redact_secrets(versions, &[]), versions);
    }

    #[test]
    fn validates_launch_inputs_for_missing_java_and_invalid_profile() {
        let tmp = tempfile::tempdir().unwrap();
        let java_bin = tmp.path().join("java");
        std::fs::write(&java_bin, "stub").unwrap();
        let java_path = java_bin.to_string_lossy().to_string();

        let game_dir = tmp.path().join("instance");
        std::fs::create_dir_all(&game_dir).unwrap();

        let base_inst = Instance {
            id: "inst-valid".into(),
            name: "Valid Profile".into(),
            mc_version: "1.21.4".into(),
            loader: ModLoaderKind::Vanilla,
            loader_version: None,
            ram_min_mb: 1024,
            ram_max_mb: 4096,
            jvm_args: String::new(),
            game_dir: game_dir.to_string_lossy().to_string(),
            width: Some(1280),
            height: Some(720),
            last_played: None,
            created_at: "2026-01-01T00:00:00Z".into(),
            mod_count: 0,
            signature_pack_id: None,
            total_playtime_secs: 0,
            java_major_override: None,
            java_path_override: None,
            quick_connect_server: None,
        };
        let base_bundle = ResolvedLaunchBundle {
            version_id: "1.21.4".into(),
            main_class: "net.minecraft.client.main.Main".into(),
            asset_index_id: "19".into(),
            assets_dir: tmp.path().join("assets"),
            natives_dir: tmp.path().join("natives"),
            classpath: vec![tmp.path().join("client.jar")],
            java_major_version: 21,
            legacy_minecraft_args: None,
            modern_game_args: vec![],
            modern_jvm_args: vec![],
        };
        let base_session = AuthenticatedSession {
            username: "Steve".into(),
            uuid: "00000000-0000-3000-8000-000000000000".into(),
            access_token: "0".into(),
            xuid: "0".into(),
            account_type: AccountType::Offline,
        };

        assert!(
            validate_launch_inputs(&java_path, &base_inst, &base_bundle, &base_session).is_ok()
        );

        // Missing/empty/directory Java paths
        assert!(
            validate_launch_inputs("   ", &base_inst, &base_bundle, &base_session)
                .unwrap_err()
                .to_string()
                .contains("missing")
        );
        assert!(validate_launch_inputs(
            &tmp.path().to_string_lossy(),
            &base_inst,
            &base_bundle,
            &base_session
        )
        .unwrap_err()
        .to_string()
        .contains("directory"));
        let missing_java = tmp
            .path()
            .join("no-such-java")
            .to_string_lossy()
            .to_string();
        assert!(
            validate_launch_inputs(&missing_java, &base_inst, &base_bundle, &base_session)
                .unwrap_err()
                .to_string()
                .contains("not found")
        );

        // Invalid RAM bounds
        let mut bad_ram = base_inst.clone();
        bad_ram.ram_min_mb = 4096;
        bad_ram.ram_max_mb = 1024;
        assert!(
            validate_launch_inputs(&java_path, &bad_ram, &base_bundle, &base_session)
                .unwrap_err()
                .to_string()
                .contains("exceeds")
        );

        // Empty profile name / zero width
        let mut bad_name = base_inst.clone();
        bad_name.name = "  ".into();
        assert!(
            validate_launch_inputs(&java_path, &bad_name, &base_bundle, &base_session).is_err()
        );

        let mut bad_dim = base_inst.clone();
        bad_dim.width = Some(0);
        assert!(validate_launch_inputs(&java_path, &bad_dim, &base_bundle, &base_session).is_err());

        // Game dir pointing to a file
        let mut file_dir = base_inst.clone();
        file_dir.game_dir = java_path.clone();
        assert!(
            validate_launch_inputs(&java_path, &file_dir, &base_bundle, &base_session)
                .unwrap_err()
                .to_string()
                .contains("is a file")
        );

        // Empty classpath / main class / username
        let mut bad_bundle = base_bundle.clone();
        bad_bundle.classpath.clear();
        assert!(
            validate_launch_inputs(&java_path, &base_inst, &bad_bundle, &base_session).is_err()
        );

        let mut bad_main = base_bundle.clone();
        bad_main.main_class = "  ".into();
        assert!(validate_launch_inputs(&java_path, &base_inst, &bad_main, &base_session).is_err());

        let mut bad_session = base_session.clone();
        bad_session.username = "".into();
        assert!(
            validate_launch_inputs(&java_path, &base_inst, &base_bundle, &bad_session).is_err()
        );
    }

    #[test]
    fn quick_connect_server_appends_server_and_optional_port_args() {
        assert_eq!(
            parse_quick_connect_server("play.example.com"),
            Some(("play.example.com".into(), None))
        );
        assert_eq!(
            parse_quick_connect_server("play.example.com:25566"),
            Some(("play.example.com".into(), Some(25566)))
        );
        assert_eq!(
            parse_quick_connect_server("[::1]"),
            Some(("::1".into(), None))
        );
        assert_eq!(
            parse_quick_connect_server("[::1]:25570"),
            Some(("::1".into(), Some(25570)))
        );
        assert_eq!(
            parse_quick_connect_server("::1"),
            Some(("::1".into(), None))
        );
        assert_eq!(parse_quick_connect_server("   "), None);
        assert_eq!(parse_quick_connect_server("bad host"), None);
        assert_eq!(parse_quick_connect_server(":25565"), None);
        assert_eq!(parse_quick_connect_server("play.example.com:"), None);
        assert_eq!(parse_quick_connect_server("[]:25565"), None);
        assert_eq!(parse_quick_connect_server("[::1]extra"), None);
        assert_eq!(parse_quick_connect_server("foo:bar:baz"), None);
        assert_eq!(parse_quick_connect_server("[not-ipv6]:25565"), None);
        assert_eq!(parse_quick_connect_server("--demo"), None);
        assert_eq!(parse_quick_connect_server("play.example.com:0"), None);
        assert_eq!(parse_quick_connect_server("play.example.com:70000"), None);
        assert_eq!(parse_quick_connect_server("https://play.example.com"), None);

        assert!(!supports_quick_play_multiplayer("1.8.9"));
        assert!(!supports_quick_play_multiplayer("1.19.4"));
        assert!(supports_quick_play_multiplayer("1.20"));
        assert!(supports_quick_play_multiplayer("1.20.4"));
        assert!(supports_quick_play_multiplayer("1.21.4"));
        assert!(supports_quick_play_multiplayer("26.4.1"));
        assert!(supports_quick_play_multiplayer("23w14a"));
        assert!(!supports_quick_play_multiplayer("23w13a"));

        let make_bundle = |ver: &str| ResolvedLaunchBundle {
            main_class: "net.minecraft.client.main.Main".into(),
            version_id: ver.into(),
            asset_index_id: "19".into(),
            assets_dir: PathBuf::from("/meta/assets"),
            natives_dir: PathBuf::from("/games/test/natives"),
            classpath: vec![PathBuf::from(format!("/versions/{ver}.jar"))],
            java_major_version: 21,
            legacy_minecraft_args: None,
            modern_game_args: vec![],
            modern_jvm_args: vec![],
        };

        // Legacy (< 1.20) emits --server / --port
        for legacy_ver in ["1.8.9", "1.19.4"] {
            let mut inst = sample_instance(legacy_ver);
            inst.quick_connect_server = Some("play.example.com:25566".into());
            let built =
                build_command_args(&inst, &make_bundle(legacy_ver), &offline_session(), ";");
            let server_idx = built.args.iter().position(|a| a == "--server").unwrap();
            assert_eq!(built.args[server_idx + 1], "play.example.com");
            assert_eq!(built.args[server_idx + 2], "--port");
            assert_eq!(built.args[server_idx + 3], "25566");
            assert!(!built.args.iter().any(|a| a == "--quickPlayMultiplayer"));

            inst.quick_connect_server = Some("mc.hypixel.net".into());
            let built_no_port =
                build_command_args(&inst, &make_bundle(legacy_ver), &offline_session(), ";");
            let server_idx = built_no_port
                .args
                .iter()
                .position(|a| a == "--server")
                .unwrap();
            assert_eq!(built_no_port.args[server_idx + 1], "mc.hypixel.net");
            assert!(!built_no_port.args.iter().any(|a| a == "--port"));
            assert!(!built_no_port
                .args
                .iter()
                .any(|a| a == "--quickPlayMultiplayer"));
        }

        // Modern (1.20+) emits --quickPlayMultiplayer
        for modern_ver in ["1.20.4", "1.21.4", "26.4.1"] {
            let mut inst = sample_instance(modern_ver);
            inst.quick_connect_server = Some("play.example.com:25566".into());
            let built =
                build_command_args(&inst, &make_bundle(modern_ver), &offline_session(), ";");
            let qp_idx = built
                .args
                .iter()
                .position(|a| a == "--quickPlayMultiplayer")
                .unwrap();
            assert_eq!(built.args[qp_idx + 1], "play.example.com:25566");
            assert!(!built.args.iter().any(|a| a == "--server"));
            assert!(!built.args.iter().any(|a| a == "--port"));

            inst.quick_connect_server = Some("[::1]:25570".into());
            let built_v6 =
                build_command_args(&inst, &make_bundle(modern_ver), &offline_session(), ";");
            let qp_idx = built_v6
                .args
                .iter()
                .position(|a| a == "--quickPlayMultiplayer")
                .unwrap();
            assert_eq!(built_v6.args[qp_idx + 1], "[::1]:25570");

            inst.quick_connect_server = Some("[::1]".into());
            let built_v6_no_port =
                build_command_args(&inst, &make_bundle(modern_ver), &offline_session(), ";");
            let qp_idx = built_v6_no_port
                .args
                .iter()
                .position(|a| a == "--quickPlayMultiplayer")
                .unwrap();
            assert_eq!(built_v6_no_port.args[qp_idx + 1], "[::1]");
        }
    }
}
