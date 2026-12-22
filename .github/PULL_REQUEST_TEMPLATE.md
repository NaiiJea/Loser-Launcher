## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issue

<!-- e.g. Closes #123 -->

## Type of Change

- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Refactor / Chore (`refactor:` / `chore:`)
- [ ] Documentation (`docs:`)
- [ ] Security (`fix:` / `chore:`)

## Verification Checklist

- [ ] PR title uses a Conventional Commit prefix (used by Squash & Merge and **Release Please** on `main`)
- [ ] `src-tauri/` (main app) and `installer/` (`LoserLauncherSetup.exe` bootstrapper) remain strictly separate
- [ ] `npm run version:check`
- [ ] `npm run build`
- [ ] `cargo check --all-targets` (in `src-tauri/`)
- [ ] `cargo clippy --all-targets -- -D warnings` (in `src-tauri/`)
- [ ] `cargo test` (in `src-tauri/`)
- [ ] If `installer/` was modified: verified `npm ci`, `npm run build`, and `cargo check` inside `installer/` / `installer/src-tauri/`

## Screenshots / Notes

<!-- Attach UI screenshots or any additional context for reviewers. -->
