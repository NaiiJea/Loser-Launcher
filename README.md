# Loser Launcher

A fast, lightweight, cross-platform **Minecraft: Java Edition** launcher built with **Tauri v2**, **Rust**, and **React / TypeScript / Tailwind CSS**. Designed for minimal RAM overhead and compatibility from legacy **1.8.9** through the latest **2026** releases. No ads, no Electron bloat, no excuses.

## Features (v0.1.0)

- **Isolated Instances (`instances.rs`):** Every profile gets its own `gameDir`, Minecraft version, mod loader (`Vanilla`, `Fabric`, or `Ornithe`), RAM min/max sliders, custom JVM arguments, and `MODS | RESOURCE PACKS | SHADERS` content manager with drag-and-drop `.zip` import.
- **Concurrent Download Engine (`downloader.rs`):** Fetches official Mojang `version_manifest_v2.json`, Fabric Meta API (`meta.fabricmc.net`), and Ornithe Meta API v3 (`meta.ornithemc.net`) profiles, downloading client JARs, libraries, OS-specific natives, and assets concurrently with SHA-1 verification and live progress events.
- **Loser Signature Packs (`signature_packs.rs`):** Install curated profiles (*Loser PvP 1.8.9*, *Loser Modern PvP*, *Loser SMP+*, *Loser Lite*) in 1 click via Modrinth API v2 with recursive required-dependency resolution and graceful optional mod skipping.
- **Automatic Java Runtime Manager (`java.rs`):** Detects system Java installs or downloads the required **Adoptium Temurin JRE** (Java 8 for 1.8.9, Java 17/21/25 for modern releases) automatically with SHA-256 verification.
- **Microsoft Auth & Offline Accounts (`auth.rs`):** Out-of-the-box Microsoft OAuth2 **Device Code Flow** powered by `portablemc` (no Azure setup required; optional `LOSER_MS_CLIENT_ID` override), persistent storage via `msa::Database`, offline/dev profiles, automatic token refresh, and automatic `access_token` redaction in console logs.
- **Process Launcher & Live Console (`launcher.rs`):** Handles legacy (`minecraftArguments`) and modern (`arguments.jvm`/`arguments.game`) launch specs across Windows, Linux, and macOS, streaming `stdout`/`stderr` live to the console view. Supports 1-click server Quick-Join (`--quickPlayMultiplayer` for 1.20+/26.x, `--server`/`--port` for 1.8.9–1.19.4).
- **Modrinth Integration (`modrinth.rs`):** Search Modrinth API v2 filtered by the active instance's MC version and loader, one-click install into `mods/`, toggle `.jar` / `.jar.disabled`, and remove mods.
- **Pro Launcher Features:**
  - **Windows 11 Bedrock Switch (`bedrock.rs`):** Native `minecraft://` launch, external server quick-join, and `com.mojang` folder shortcut (cleanly hidden on Linux/macOS).
  - **Discord Rich Presence (`rpc.rs`):** Live launcher/in-game status with session timestamps, toggleable in Settings with optional custom App ID.
  - **3D Skin Wardrobe (`skins.rs`):** Interactive `skinview3d` preview with `IDLE`/`WALK`/`RUN`, `CLASSIC`/`SLIM`, local procedural cape toggle, PNG import, and Mojang skin upload for Microsoft accounts.
  - **Screenshot Gallery (`media.rs`):** Scans `screenshots/*.png` across all instances with profile filtering, dark lightbox, OS clipboard copy, and file manager reveal.
  - **Local Playtime Tracker (`playtime.rs`):** Persists elapsed runtime locally per instance with zero telemetry.
- **Themes & Pixel Style:** 5 dark color palettes (`ICE`, `EMERALD`, `CRIMSON`, `AMBER`, `MONO`), 5 offline background presets + custom image picker with blur/dim sliders, and a 1-click `MODERN` / `PIXEL` UI mode switch.
- **Remote-First Browser Preview:** `src/lib/tauri.ts` automatically falls back to mock mode (backed by `localStorage` and public Mojang/Modrinth/mcsrvstat reads) when `window.__TAURI_INTERNALS__` is absent.

## Project Structure

```text
Loser-Launcher/
├── scripts/
│   └── version.mjs           # Zero-dependency SemVer sync checker & release bumper
├── src/                      # React + TypeScript + Tailwind v4 frontend
│   ├── components/           # Sidebar, TitleBar, BackgroundLayer, modals
│   ├── lib/tauri.ts          # Dual-mode IPC layer (Tauri invoke/listen + browser mock)
│   ├── types/launcher.ts     # Shared TypeScript interfaces matching Rust backend
│   └── views/                # Home, Profiles, Packs, Mods, Skins, Media, Console, Settings
├── src-tauri/                # Tauri v2 Rust backend
│   ├── resources/            # Bundled Signature Packs catalog JSON
│   └── src/
│       ├── core/
│       │   ├── auth.rs       # Offline UUID + PortableMC Microsoft Device Code Flow
│       │   ├── bedrock.rs    # Windows 11 Bedrock detection & minecraft:// launch
│       │   ├── downloader.rs # Mojang manifest, concurrent SHA-1 downloads, natives
│       │   ├── events.rs     # Progress, console, signature & launch state events
│       │   ├── instances.rs  # Instance CRUD, atomic JSON, mod & content pack helpers
│       │   ├── java.rs       # System detection + Adoptium Temurin auto-download
│       │   ├── launcher.rs   # Arg assembly, quick-join & live stdout/stderr streaming
│       │   ├── loaders.rs    # ModLoader trait + Vanilla, Fabric & Ornithe
│       │   ├── media.rs      # Screenshot scanner, PNG clipboard copy & reveal
│       │   ├── modrinth.rs   # Modrinth API v2 search & SHA-1 verified install
│       │   ├── paths.rs      # OS app data directory layout
│       │   ├── playtime.rs   # Local elapsed playtime tracker
│       │   ├── rpc.rs        # Discord Rich Presence worker
│       │   ├── server_status.rs
│       │   ├── settings.rs   # Launcher, theme & Discord RPC settings
│       │   ├── signature_packs.rs # Curated pack installer & dependency resolver
│       │   └── skins.rs      # Local skin wardrobe & Mojang skin upload
│       ├── commands.rs       # Tauri #[tauri::command] handlers
│       ├── error.rs          # Unified LauncherError
│       └── lib.rs            # Tauri builder & plugin wiring
└── .github/workflows/        # ci.yml (PR/main checks) & build.yml (release artifacts)
```

## Development

### Prerequisites

- **Node.js 20+** and **npm**
- **Rust (stable)** via `rustup`
- **Linux system packages** (Ubuntu/Debian):
  ```bash
  sudo apt-get update && sudo apt-get install -y \
    libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev \
    libappindicator3-dev libxdo-dev patchelf
  ```

### Browser Preview Mode (No native build required)

```bash
npm install
npm run dev
```

Open `http://localhost:1420` in your browser. All UI views, simulated launches, live console streaming, and Modrinth/Mojang browsing work in mock mode.

### Native Desktop Dev

```bash
npm install
npm run tauri dev
```

### Microsoft Sign-In

Microsoft login works out of the box via `portablemc`'s public Device Code Flow client ID—no Azure setup required. To use your own Azure App Registration (public client, Device Code Flow enabled), set `LOSER_MS_CLIENT_ID`:

```bash
# Linux / macOS
export LOSER_MS_CLIENT_ID="your-azure-client-id"
npm run tauri dev

# Windows (PowerShell)
$env:LOSER_MS_CLIENT_ID="your-azure-client-id"
npm run tauri dev
```

## Verification & Testing

```bash
# Version sync check
npm run version:check

# Frontend type-check & production build
npx tsc --noEmit
npm run build

# Rust backend check & unit tests
cd src-tauri
cargo check
cargo test
```

## Versioning & Releases

Loser Launcher uses [Semantic Versioning](https://semver.org/) and keeps all manifests in sync (`package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock`) via [`scripts/version.mjs`](scripts/version.mjs).

```bash
# Verify every manifest matches (and optionally matches a git tag)
npm run version:check
npm run version:check -- --tag v0.1.0

# Preview or apply a bump without committing
npm run version:bump -- patch --dry-run
npm run version:bump -- minor   # or patch | major | 1.2.3

# Bump manifests, promote CHANGELOG.md, commit, and create annotated tag vX.Y.Z
npm run release -- patch        # or minor | major | 1.2.3

# Push commit + tag to trigger GitHub Actions release builds
git push origin main --follow-tags
```

Pushing a version tag matching `v*` verifies tag/manifest parity and runs `.github/workflows/build.yml` to build a draft GitHub Release with:

- **Windows (x64):** `.msi` and `.exe` installers
- **Linux (x64):** `.AppImage` bundle

Continuous integration (`.github/workflows/ci.yml`) runs version sync, TypeScript/Vite build, and `cargo check && cargo test` on every push and pull request to `main`.
