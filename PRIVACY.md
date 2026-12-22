# Privacy Policy

Loser Launcher is a local-first desktop application. It collects **no telemetry, no analytics, no crash reports, and no third-party advertising data**.

We do not operate any tracking servers or sell or share user data.

## Local Data Storage

All launcher state, instances, and managed Java runtimes are stored locally on your computer inside your operating system's app data directory:

- `instances.json` — instance profiles, loader settings, memory limits, per-instance Java overrides, and playtime counters.
- `accounts.json` — local account metadata and offline accounts.
- `msa_accounts.json` — Microsoft authentication metadata and tokens needed to keep you signed in.
- `settings.json` — default JVM arguments, memory defaults, download concurrency, global Java path override, and Discord Rich Presence toggle.

You can delete any of these files at any time to remove the stored data.

## Local Integrations (Optional)

- **Discord Rich Presence (RPC)** — when enabled in Settings, Loser Launcher connects solely to a locally running Discord client via OS IPC (Windows Named Pipe `\\.\pipe\discord-ipc-0..9` or Unix socket `$XDG_RUNTIME_DIR/discord-ipc-0..9`) to show your current menu or active Minecraft instance. No data is sent to any Loser Launcher server, and the integration can be disabled at any time.

## External Services Contacted

Loser Launcher only connects to external services required to authenticate, download game files, manage mods, install Java runtimes, or display avatars:

| Service | Purpose |
| :--- | :--- |
| **Microsoft / Xbox Live / Minecraft Services** | OAuth device-code authentication, session refresh, and Minecraft ownership verification. |
| **Mojang Piston / Libraries / Resources** (`piston-meta.mojang.com`, `libraries.minecraft.net`, `resources.download.minecraft.net`) | Downloading official Minecraft version manifests, client JARs, libraries, and game assets. |
| **Modrinth** (`api.modrinth.com`, `cdn.modrinth.com`) | Searching and downloading mods and Signature Pack dependencies. |
| **Eclipse Adoptium** (`api.adoptium.net`) | Downloading managed Temurin Java runtimes when requested. |
| **Fabric Meta & Maven** (`meta.fabricmc.net`, `maven.fabricmc.net`) | Fetching Fabric loader version metadata and libraries for modded profiles. |
| **Ornithe Meta & Maven** (`meta.ornithemc.net`, `maven.ornithemc.net`) | Fetching Ornithe loader version metadata and libraries for modded profiles. |
| **Maven Central** (`repo1.maven.org`) | Downloading supporting Java/logging libraries required by modded profiles. |
| **mc-heads.net** | Fetching player head avatars for account display. |
| **Google Fonts** (`fonts.googleapis.com`, `fonts.gstatic.com`) | Loading the UI font (`Inter`). |
| **GitHub Releases API** (`api.github.com` / `github.com/NaiiJea/Loser-Launcher/releases`) | Contacted by the Windows bootstrapper (`LoserLauncherSetup.exe`) to discover and download the latest launcher release. |

## Third-Party Policies

Requests made to the services above are subject to their respective privacy policies.
