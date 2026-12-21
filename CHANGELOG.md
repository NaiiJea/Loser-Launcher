# Changelog

All notable changes to **Loser Launcher** are documented in this file.

This project follows the principles of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses [Semantic Versioning](https://semver.org/).

---

## [Unreleased]

_No unreleased changes documented._

---

## [1.0.0-beta.2] - 2026-12-21

> **Security, stability, and architectural improvements**
>
> This release focuses on strengthening application security, improving launcher reliability, and simplifying the overall feature set.

### 🔒 Security

- Enforced a strict **Content Security Policy (CSP)** in `tauri.conf.json`, including `frame-ancestors 'none'`.
- Replaced direct operating system command execution (`rundll32`, `explorer`, `open`, and `xdg-open`) with `tauri-plugin-opener`.
- Strengthened input validation and execution safety through:
  - Strict URL parsing.
  - Instance directory canonicalization.
  - Java executable validation.
- Upgraded the `zip` crate from `2.6.1` to `9.10.0`.

### 🛠️ Fixed

**Data Integrity & Persistence**
- Hardened atomic JSON persistence for:
  - `instances.json`
  - `accounts.json`
  - `settings.json`
- Improved handling of temporary files during concurrent downloads.
- Added automatic recovery for corrupted cached Mojang JSON files.

**Java Runtime & Launching**
- Deduplicated loader-overridden libraries on the Java classpath.
- Added persistent `javaPathOverride` support.
- Introduced an Adoptium JDK fallback.
- Applied Windows `CREATE_NO_WINDOW` to prevent unwanted console windows.
- Implemented safe staging and swapping for managed Java runtimes.
- Added protection against simultaneous launch attempts.
- Improved child process cleanup and reaping.

**Authentication & Logging**
- Expanded console log redaction to protect sensitive tokens and Bearer credentials.
- Added a cancellation guard for Microsoft authentication.

**Modding & User Interface**
- Added an Ornithe loader version picker.
- Improved handling of optional pack mods by gracefully skipping unavailable entries.
- Resolved race conditions and slug-related issues in `ModBrowserView`.

### 🗑️ Removed

The following features and components were removed to reduce complexity and streamline the launcher:

**Integrations & Services**
- Bedrock UWP launcher.
- Discord Rich Presence (RPC).
- Automatic updater.
- Server status monitoring and Quick-Play pingers.

**Customization & Media**
- 3D Skin Wardrobe (`skinview3d`).
- Screenshot Gallery.
- Resource pack and shader drag-and-drop functionality.
- Multiple themes and pixel-style CSS overrides.

**Launcher Components**
- Forge and NeoForge implementation stubs.
- First-run setup screen.

---

## [0.2.2] - 2026-12-20

### 🔄 Changed

- Updated the title bar to retrieve and display the application version directly from Tauri.

---

## [0.2.1] - 2026-12-20

### 🔄 Changed

- Removed unnecessary outer frames from menu views for a cleaner interface.

---

## [0.2.0] - 2026-12-20

### ✨ Added

- Integrated an updater powered by GitHub Releases.
- Added update status information to the Settings interface.

### 🔄 Changed

- Simplified and shortened project documentation.

---

## [0.1.0] - 2026-12-20

> **Initial Release**
>
> The first release of Loser Launcher, introducing its core functionality and integrations.

### ✨ Added

**Core Launcher**
- Java Edition launching functionality.
- Microsoft account authentication.
- Support for four Modrinth modpacks.

**Modding & Compatibility**
- Fabric profile support.
- Ornithe profile support.
- Bedrock Edition switching.

**Customization & Media**
- Skin management.
- Screenshot functionality.
- Customizable themes and interface modes.

**Integrations & Infrastructure**
- Discord Rich Presence.
- Server Quick-Join functionality.
- Automated release workflows.

---

## Release History

For additional details, visit the [GitHub repository](https://github.com/NaiiJea/Loser-Launcher).

---

*Maintained by the Loser Launcher project.*
