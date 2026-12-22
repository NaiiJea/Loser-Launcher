# Security Policy

## Supported Versions

Only the latest release on the current beta line receives security fixes and updates:

| Version | Supported |
| :--- | :--- |
| `1.0.0-beta.x` (latest: `1.0.0-beta.6`) | Yes |
| `< 1.0.0-beta.1` | No |

## Reporting a Vulnerability

If you discover a security issue in Loser Launcher (main app or Windows bootstrapper `LoserLauncherSetup.exe`), please report it privately through **[GitHub Security Advisories](https://github.com/NaiiJea/Loser-Launcher/security/advisories/new)** (`Security` → `Advisories` → `Report a vulnerability` on `NaiiJea/Loser-Launcher`).

If you prefer to open a GitHub issue for a non-sensitive concern, **do not include** access tokens, refresh tokens, session IDs, account files (`accounts.json`, `msa_accounts.json`), or unredacted logs.

Please include:
- A clear description of the issue and its potential impact.
- Affected component (main app or Windows bootstrapper `LoserLauncherSetup.exe`).
- Steps to reproduce or a proof of concept.
- Your OS and launcher version.

## Release Binaries & Windows SmartScreen

Release binaries (including the Windows NSIS installer and `LoserLauncherSetup.exe` bootstrapper) are currently **unsigned open-source builds**. As a result, Windows SmartScreen may display a "Windows protected your PC" warning on first run.

- Only download binaries from the official [GitHub Releases](https://github.com/NaiiJea/Loser-Launcher/releases) page for `NaiiJea/Loser-Launcher`.
- You can inspect the source code and build workflows under `.github/workflows/build.yml` or build from source at any time.

## Built-in Safeguards

- **Strict Content Security Policy (CSP):** Restricts script, style, image, font, and connection origins in `src-tauri/tauri.conf.json`, with `object-src 'none'`, `frame-src 'none'`, and `frame-ancestors 'none'`.
- **Safe External Opening:** External URLs and instance folders are opened through `tauri-plugin-opener` with HTTPS URL validation rather than raw OS shell commands.
- **Path Validation:** Instance directories are canonicalized before access to prevent path traversal outside managed locations.
- **Atomic Persistence:** Local configuration files (`instances.json`, `accounts.json`, `msa_accounts.json`, `settings.json`) are written atomically to reduce the risk of corruption.
- **OAuth Device-Code Flow:** Microsoft sign-in uses the standard OAuth 2.0 device-code flow. Loser Launcher never asks for or stores your Microsoft password.
- **Log Redaction:** Authentication tokens and `Bearer` headers are redacted from console logs.
