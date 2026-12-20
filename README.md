# Loser Launcher

Minecraft Java Edition launcher with Windows Bedrock support.

## Stack

Tauri v2, Rust, React/TypeScript, `portablemc`.

## Dev

```sh
npm install
npm run dev
npm run tauri dev
```

## Release & Updater Keys

- Generate keys: `npx tauri signer generate -w ~/.tauri/loser-launcher.key`
- Add the private key and password as `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in GitHub Actions secrets.
- Put the generated public key in `src-tauri/tauri.conf.json` as `plugins.updater.pubkey`.
