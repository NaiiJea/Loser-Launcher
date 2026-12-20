# Changelog

All notable changes to **Loser Launcher** are documented in this file.

This project adheres to [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-20

### Added

- **Core Launcher Engine (Phase 1)**
  - Isolated game instances (`instances.rs`) with per-instance `gameDir`, Minecraft version, mod loader, RAM min/max sliders, and custom JVM arguments.
  - Concurrent, SHA-1-verified download engine (`downloader.rs`) fetching Mojang `version_manifest_v2.json`, Fabric Meta API profiles, client JARs, libraries, OS-specific natives, and assets with live progress events.
  - Automatic Java runtime manager (`java.rs`) detecting system installs and downloading Adoptium Temurin JREs (Java 8/17/21/25) with SHA-256 verification.
  - Process launcher (`launcher.rs`) supporting legacy (`minecraftArguments`) and modern (`arguments.jvm` / `arguments.game`) launch specs across Windows, Linux, and macOS with live `stdout`/`stderr` streaming.
  - Modrinth API v2 integration (`modrinth.rs`) for searching, filtering by instance version/loader, one-click installing, toggling, and deleting mods.
  - Live server status polling via `api.mcsrvstat.us` and dual-mode IPC (`src/lib/tauri.ts`) with full browser mock preview fallback.
- **Microsoft Authentication (Phase 2)**
  - Microsoft OAuth2 Device Code Flow powered by `portablemc` (`msa` module) with zero Azure setup required and optional `LOSER_MS_CLIENT_ID` override.
  - Persistent account storage via `msa::Database`, offline/dev account support, account switching, automatic token refresh before launch, and automatic `access_token` redaction across console logs.
  - Account switcher popover with player skin head avatars (`mc-heads.net`), `Online`/`Offline` badges, and Device Code login modal.
- **Lunar / NoRisk UI Overhaul (Phase 3)**
  - Frameless custom desktop window chrome (`TitleBar.tsx`), slim 64px left icon rail, atmospheric backdrop, translucent floating glass panels, and bottom-center Launch Dock with inline progress bar and quick profile switcher.
  - Strict zero-filler, utilitarian interface copy.
- **Loser Signature Packs & Ornithe Support (Phase 4)**
  - `OrnitheLoader` implementation using Ornithe Meta API v3 (`meta.ornithemc.net/v3/versions/fabric-loader/{mc_version}`).
  - Bundled 4-pack Signature catalog (`signature_packs.json`: *Loser PvP 1.8.9*, *Loser Modern PvP*, *Loser SMP+*, *Loser Lite*) with recursive Modrinth required-dependency resolution, graceful optional mod skipping, and `signature:progress` events.
- **Appearance & Theme System (Phase 5)**
  - Zero-flicker CSS custom property theme engine (`data-color-theme`, `data-ui-style`) with 5 dark color palettes (`ICE`, `EMERALD`, `CRIMSON`, `AMBER`, `MONO`).
  - 5 offline CSS background presets (`VOID`, `DEEP FREEZE`, `NETHER`, `END`, `VOXEL GRID`) plus custom image picker (`tauri-plugin-dialog`) and `BLUR`/`DIM` sliders.
  - Blocky Minecraft `PIXEL` style mode with zero radii, beveled stone borders, pixel typography, and 1-click sidebar toggle.
- **Pro Launcher Features (Phase 6)**
  - Windows 11 Bedrock Edition switch (`bedrock.rs`) with native `minecraft://` launch, external server quick-join, and `com.mojang` folder shortcut (cleanly disabled on Linux/macOS).
  - 1-click server Quick-Join (`--quickPlayMultiplayer` for 1.20+/26.x, `--server`/`--port` for 1.8.9–1.19.4) directly from the Home server status pill.
  - Discord Rich Presence (`rpc.rs`) via `discord-rich-presence` with live session timestamps, Settings `ON`/`OFF` toggle, and optional custom App ID.
  - Interactive 3D Skin Wardrobe (`skins.rs`, `SkinsView.tsx`) powered by `skinview3d` with `IDLE`/`WALK`/`RUN`, `CLASSIC`/`SLIM`, local procedural cape toggle, skin import/delete, and Mojang profile skin upload for Microsoft accounts.
  - Screenshot Gallery (`media.rs`, `MediaView.tsx`) scanning `screenshots/*.png` across all instances sorted by full modified timestamp, with profile filtering, dark lightbox, OS clipboard copy, and file manager reveal.
  - Selected-profile content drawer (`InstancesView.tsx`) with `MODS | RESOURCE PACKS | SHADERS` sub-tabs and drag-and-drop `.zip` import.
  - Local playtime tracker (`playtime.rs`) persisted per instance and surfaced on profile tiles and the Home Launch Dock.
- **CI/CD & Versioning**
  - GitHub Actions CI (`ci.yml`) and cross-platform Release workflow (`build.yml`) for Windows (`.msi`/`.exe`) and Linux (`.AppImage`).
  - Zero-dependency version manager (`scripts/version.mjs`) keeping `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` in sync.

[Unreleased]: https://github.com/NaiiJea/Loser-Launcher/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/NaiiJea/Loser-Launcher/releases/tag/v0.1.0
