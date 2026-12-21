# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.0.0-beta.x` | :white_check_mark: Yes |
| `< 1.0.0` | :x: No |

Security fixes are applied to the latest beta/release on `main`. Please make sure you are running the most recent version before reporting an issue.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, report vulnerabilities privately using **GitHub Private Vulnerability Reporting**:

- [Open a private security advisory](https://github.com/NaiiJea/Loser-Launcher/security/advisories/new)

### What to Include

To help reproduce and resolve the issue quickly, please include:

- Affected launcher version (e.g. `1.0.0-beta.2`) and operating system
- Clear, step-by-step instructions to reproduce the vulnerability
- Proof of concept, logs, or screenshots (with personal info and tokens redacted)
- Potential impact and any suggested remediation, if known

### Response & Disclosure

- Maintainers aim to acknowledge new reports within **72 hours** on a best-effort basis.
- You will receive status updates as the report is triaged, fixed, and prepared for release.
- Please allow reasonable time for a fix and release before publicly disclosing details (coordinated disclosure).

## Security Scope

Areas of particular interest for Loser Launcher include:

- **Tauri IPC & Content Security Policy (CSP)** boundaries in `src-tauri/tauri.conf.json`
- **Microsoft authentication** and token storage/redaction in logs
- **Process spawning** (Java runtime discovery/validation and external URL/folder opening)
- **Local filesystem & archive handling** (path traversal, instance directory canonicalization, zip/tar extraction)
- **Download & mod integrity** (Mojang, Fabric, Ornithe, and Modrinth endpoints)

Out of scope:

- Vulnerabilities inside Minecraft itself, Java runtimes, or third-party mods/loaders (please report those upstream).
- Denial-of-service or issues requiring physical access to an already-compromised user machine.
