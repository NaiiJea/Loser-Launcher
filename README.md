<div align="center">

<img src="https://i.imgur.com/TkaL7D8.png" alt="Loser Launcher">

# Loser Launcher

A lightweight, open-source desktop launcher for Minecraft: Java Edition.

[![Release](https://img.shields.io/github/v/release/NaiiJea/Loser-Launcher?include_prereleases&style=flat-square&color=18181b)](https://github.com/NaiiJea/Loser-Launcher/releases)
[![License](https://img.shields.io/badge/license-GPL--3.0--only-18181b?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux-18181b?style=flat-square)](https://github.com/NaiiJea/Loser-Launcher/releases)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8D8?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)

</div>

---

## Features

- **Vanilla, Fabric & Ornithe profiles** — Create and manage isolated instances with per-instance memory, JVM flags, and loader versions.
- **4 Signature Packs** — One-click setup for curated packs (`Loser PvP 1.8.9`, `Loser Modern PvP`, `Loser SMP+`, and `Loser Lite`).
- **Modrinth browser** — Search, install, toggle, and remove mods directly inside any instance.
- **Eclipse Temurin runtime manager & selector** — Detect installed Java runtimes, download managed Temurin JREs (Java 8, 17, 21, 25), or pick a custom `java`/`javaw` executable per instance or globally.
- **Live console** — Stream launcher and game logs in real time with level filtering, search, and redacted copy/export (automatic token, `Bearer`, and sensitive path redaction).
- **Optional Discord Rich Presence** — Local IPC integration (toggleable in Settings) displaying your launcher or active Minecraft instance status.
- **Microsoft OAuth device-code sign-in** — Sign in via the standard browser device-code flow without entering or storing your password in the app.
- **`Ctrl+K` command palette** — Quickly jump between views, instances, and launcher actions.

## Installation

Download the latest release from [GitHub Releases](https://github.com/NaiiJea/Loser-Launcher/releases):

- **Windows (x64):** Run `LoserLauncherSetup.exe` (bootstrapper) or the NSIS installer.
- **Linux:** Download the `.AppImage` or `.deb` package.

> **Windows SmartScreen note:** Release builds are currently unsigned open-source binaries, so Windows SmartScreen may show a "Windows protected your PC" prompt on first run. If you downloaded the installer from the official GitHub Releases page, click **More info → Run anyway** to continue. You can also inspect the source or build it yourself below.

## Build from Source

### Prerequisites

- [Node.js](https://nodejs.org/) 22 and npm
- [Rust](https://www.rust-lang.org/tools/install)
- [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/) for your OS

### Commands

```bash
git clone https://github.com/NaiiJea/Loser-Launcher.git
cd Loser-Launcher
npm ci
npm run tauri dev
```

For a production build:

```bash
npm run tauri build
```

To build the standalone Windows bootstrapper (`LoserLauncherSetup.exe`):

```bash
cd installer
npm ci
npm run tauri build
```

## Security & Privacy

- **[Security Policy](SECURITY.md)** — Supported versions, private vulnerability reporting, and built-in safeguards.
- **[Privacy Policy](PRIVACY.md)** — Zero telemetry, local data storage details, and the exact list of external APIs contacted.

## Attribution & License

Loser Launcher is licensed under the [GNU General Public License v3.0 (GPL-3.0-only)](LICENSE).

> **Maintenance note:** Loser Launcher is a solo project under GPL-3.0-only. The source is open and copyleft — you are free to inspect, fork, and build it yourself under the license terms. Bug reports via [GitHub Issues](https://github.com/NaiiJea/Loser-Launcher/issues) are welcome, though external pull requests and feature requests are not actively solicited.

Built with and powered by:
- [Tauri](https://tauri.app/) & [Rust](https://www.rust-lang.org/)
- [React](https://react.dev/) & [TypeScript](https://www.typescriptlang.org/)
- [Lucide](https://lucide.dev/)
- [portablemc](https://github.com/theorzr/portablemc)
- [Fabric](https://fabricmc.net/) & [Ornithe](https://ornithemc.net/)
- [Modrinth](https://modrinth.com/)
- [Eclipse Adoptium](https://adoptium.net/)

---

<div align="center">

**NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**

</div>
