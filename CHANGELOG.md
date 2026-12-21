# Changelog

## [Unreleased]

## [1.0.0-beta.2] - 2026-12-21

### Security

- Configure strict Content Security Policy (with `frame-ancestors 'none'`) in `tauri.conf.json`.
- Replace raw OS command spawning (`rundll32`/`explorer`/`open`/`xdg-open`) with `tauri-plugin-opener`, strict URL parsing, instance directory canonicalization, and Java executable validation.
- Upgrade `zip` crate from `2.6.1` to `9.10.0`.

### Removed

- Prune Bedrock UWP launcher, Discord RPC, 3D Skin Wardrobe (`skinview3d`), Screenshot Gallery, Resource/Shader drag-and-drop, Auto-Updater, Server Status/Quick-Play pingers, Forge/NeoForge stubs, multi-theme/pixel CSS overrides, and first-run setup screen.

### Fixed

- Harden atomic JSON persistence (`instances.json`, `accounts.json`, `settings.json`) and concurrent download temp files.
- Deduplicate loader-overridden libraries on classpath and auto-recover corrupt cached Mojang JSONs.
- Add `javaPathOverride` persistence, Adoptium JDK fallback, Windows `CREATE_NO_WINDOW`, and safe staging swap for managed Java runtimes.
- Add double-launch race protection, child process reaping, and expanded token/Bearer redaction in console logs.
- Add Microsoft login cancellation guard, Ornithe loader version picker, graceful optional pack mod skipping, and `ModBrowserView` race/slug fixes.

## [1.0.0-beta.1] - 2026-12-21

### Added

- Monochrome bento UI layout with custom version banners and `Ctrl+K` command palette.
- Windows NSIS installer configuration and custom installer branding assets.

### Fixed

- Support Ornithe 1.8.9 launch (natives, Java 17+, `slf4j`, `log4j`, `fastutil`, and `legacy-lwjgl3`).

## [0.2.2] - 2026-12-20

### Changed

- Read the app version from Tauri in the title bar.

## [0.2.1] - 2026-12-20

### Changed

- Remove outer frames from menu views.

## [0.2.0] - 2026-12-20

- Add GitHub Releases updater.
- Add update status to Settings.
- Shorten project documentation.

## [0.1.0] - 2026-12-20

- Add Java launcher, Microsoft sign-in, and four Modrinth packs.
- Add Fabric and Ornithe profiles, Bedrock switching, skins, screenshots, and Discord presence.
- Add themes, UI modes, server quick-join, and release workflows.

[Unreleased]: https://github.com/NaiiJea/Loser-Launcher/compare/v1.0.0-beta.2...HEAD
[1.0.0-beta.2]: https://github.com/NaiiJea/Loser-Launcher/compare/v1.0.0-beta.1...v1.0.0-beta.2
[1.0.0-beta.1]: https://github.com/NaiiJea/Loser-Launcher/compare/v0.2.2...v1.0.0-beta.1
[0.2.2]: https://github.com/NaiiJea/Loser-Launcher/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/NaiiJea/Loser-Launcher/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/NaiiJea/Loser-Launcher/compare/v0.1.0...v0.2.0
