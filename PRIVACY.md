# Privacy Policy

Loser Launcher is a local-first desktop application. It collects **no telemetry, no analytics, no crash reports, and no third-party advertising data**.

We do not operate any tracking servers or sell or share user data.

## Local Data Storage

All launcher state is stored locally on your computer inside your operating system's app data directory:

- `instances.json` — instance profiles, loader settings, memory limits, and playtime counters.
- `accounts.json` — local account metadata and Microsoft authentication tokens needed to keep you signed in.
- `settings.json` — default JVM arguments, memory defaults, download concurrency, and Java path overrides.

You can delete any of these files at any time to remove the stored data.

## External Services Contacted

Loser Launcher only connects to external services required to authenticate, download game files, manage mods, or display avatars:

| Service | Purpose |
| :--- | :--- |
| **Microsoft / Xbox Live / Minecraft Services** | OAuth device-code authentication, session refresh, and Minecraft ownership verification. |
| **Mojang Piston / Libraries** | Downloading official Minecraft version manifests, client JARs, libraries, and game assets. |
| **Modrinth** | Searching and downloading mods and Signature Pack dependencies. |
| **Eclipse Adoptium** | Downloading managed Temurin Java runtimes when requested. |
| **mc-heads.net** | Fetching player head avatars for account display. |

In addition, when creating or updating modded profiles, the launcher fetches loader version metadata from **Fabric Meta** (`meta.fabricmc.net`) and **Ornithe Meta** (`meta.ornithemc.net`).

## Third-Party Policies

Requests made to the services above are subject to their respective privacy policies.
