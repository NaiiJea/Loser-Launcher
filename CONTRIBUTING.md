# Contributing to Loser Launcher

Thank you for your interest in contributing to Loser Launcher!

Before you begin, please read our [Code of Conduct](CODE_OF_CONDUCT.md) and, if you are reporting a security issue, our [Security Policy](SECURITY.md).

## Tech Stack

- **Desktop shell:** Tauri v2
- **Backend:** Rust (2021 edition), `portablemc`
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite

## Project Structure

The repository contains two **strictly separate** Tauri applications. Do not mix their dependencies, lockfiles, or builds:

- **`src/` + `src-tauri/`** — Main launcher app (`Loser Launcher`). Built for Windows (`.exe` / NSIS) and Linux (`.AppImage` & `.deb`).
- **`installer/`** — Standalone Windows bootstrapper (`LoserLauncherSetup.exe`) with its own `package.json`, `package-lock.json`, and `installer/src-tauri/`.
- **`scripts/`** — Version validation helpers (`npm run version:check`).
- **`.github/workflows/`** — CI (`ci.yml`), cross-platform & installer builds (`build.yml`), and automated releases (`release-please.yml`).

## Prerequisites

- **Node.js 22** (with `npm`)
- **Rust** stable toolchain with `clippy` (`rustup component add clippy`)
- **Platform dependencies for Tauri v2:**
  - **Windows:** [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) and WebView2 (included on Windows 10/11).
  - **Linux (Ubuntu/Debian):**
    ```sh
    sudo apt-get update
    sudo apt-get install -y \
      build-essential \
      curl \
      wget \
      file \
      libssl-dev \
      libwebkit2gtk-4.1-dev \
      libgtk-3-dev \
      libappindicator3-dev \
      librsvg2-dev \
      patchelf \
      libxdo-dev
    ```

## Local Development

### Main App (`src/` + `src-tauri/`)

```sh
npm ci
npm run dev        # Frontend dev server only
npm run tauri dev  # Full Tauri desktop app
```

### Windows Bootstrapper (`installer/`)

```sh
cd installer
npm ci
npm run tauri build
```

## Verification Before Opening a PR

Run the same checks that CI enforces:

```sh
npm run version:check
npm run build
cd src-tauri
cargo check --all-targets
cargo clippy --all-targets -- -D warnings
cargo test
```

If your changes touch the bootstrapper under `installer/`, also verify its frontend build (`npm ci && npm run build` inside `installer/`) and Rust crate (`cargo check` inside `installer/src-tauri/`).

## Pull Request & Commit Guidelines

1. **`main` is protected:** Always create a feature branch from `main` and open a Pull Request. PRs are merged via **Squash & Merge**.
2. **Use Conventional Commits** for commit messages and especially for **PR titles** (because Squash & Merge turns the PR title into the commit on `main` that Release Please parses):
   - `feat:` new user-facing feature (minor/prerelease bump)
   - `fix:` bug fix (patch/prerelease bump)
   - `docs:` documentation only
   - `style:` formatting or UI styling with no logic change
   - `refactor:` code restructuring with no behavior change
   - `chore:` maintenance, tooling, or dependency updates
3. **Do not bump versions manually** in feature, fix, or docs PRs. Automated releases and version bumps are handled by **Release Please** (`.release-please-manifest.json` & `release-please-config.json`) on `main`.
4. **Keep `src-tauri/` and `installer/src-tauri/` separate.** Do not share or mix root and installer dependencies.
5. **Protect your privacy:** GitHub provides a noreply email address under **Settings → Emails**. You can configure it locally with:
   ```sh
   git config user.email "<id>+<username>@users.noreply.github.com"
   ```

## License

By contributing to Loser Launcher, you agree that your contributions will be licensed under the **GNU General Public License v3.0 (GPL-3.0-only)**. See [LICENSE](LICENSE) for full terms.
