# Contributing to Loser Launcher

Thank you for your interest in contributing to Loser Launcher!

Before you begin, please read our [Code of Conduct](CODE_OF_CONDUCT.md) and, if you are reporting a security issue, our [Security Policy](SECURITY.md).

## Tech Stack

- **Desktop shell:** Tauri v2
- **Backend:** Rust (2021 edition), `portablemc`
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite

## Prerequisites

- **Node.js** 22+ (with `npm`)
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

```sh
npm install
npm run dev        # Frontend dev server only
npm run tauri dev  # Full Tauri desktop app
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

## Pull Request & Commit Guidelines

1. **Branch from `main`** and keep each PR focused on a single logical change.
2. **Use Conventional Commits** for commit messages and PR titles where practical:
   - `feat:` new user-facing feature
   - `fix:` bug fix
   - `docs:` documentation only
   - `style:` formatting or UI styling with no logic change
   - `refactor:` code restructuring with no behavior change
   - `chore:` maintenance, tooling, or dependency updates
3. **Do not bump versions manually** in feature or bug-fix PRs. Versions are managed centrally with `scripts/version.mjs` (`npm run version:bump`) during releases.
4. **Update `CHANGELOG.md`** under `## [Unreleased]` if your change affects end users.
5. **Protect your privacy:** GitHub provides a noreply email address under **Settings → Emails**. You can configure it locally with:
   ```sh
   git config user.email "<id>+<username>@users.noreply.github.com"
   ```

## License

By contributing to Loser Launcher, you agree that your contributions will be licensed under the **Mozilla Public License Version 2.0 (MPL-2.0)**. See [LICENSE](LICENSE) for full terms.
