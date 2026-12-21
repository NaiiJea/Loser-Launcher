# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.0-beta.x` | Yes |
| `< 1.0.0-beta.1` | No |

## Reporting a Vulnerability

If you discover a security issue in Loser Launcher, please report it privately through **GitHub Security Advisories** (`Security` → `Advisories` → `Report a vulnerability` on this repository).

If you prefer to open a GitHub issue for a non-sensitive concern, **do not include** access tokens, refresh tokens, session IDs, account files (`accounts.json`), or unredacted logs.

Please include:
- A clear description of the issue and its potential impact.
- Steps to reproduce or a proof of concept.
- Your OS and launcher version.

## Built-in Safeguards

- **Strict Content Security Policy (CSP):** Restricts script, style, image, font, and connection origins in `tauri.conf.json`, with `object-src 'none'`, `frame-src 'none'`, and `frame-ancestors 'none'`.
- **Safe External Opening:** External URLs and instance folders are opened through `tauri-plugin-opener` with URL validation rather than raw OS shell commands.
- **Path Validation:** Instance directories are canonicalized before access to prevent path traversal outside managed locations.
- **Atomic Persistence:** Local configuration files (`instances.json`, `accounts.json`, `settings.json`) are written atomically to reduce the risk of corruption.
- **OAuth Device-Code Flow:** Microsoft sign-in uses the standard OAuth 2.0 device-code flow. Loser Launcher never asks for or stores your Microsoft password.
- **Log Redaction:** Authentication tokens and `Bearer` headers are redacted from console logs.
