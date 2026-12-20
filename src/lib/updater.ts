import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { isTauriRuntime } from './tauri';

export interface UpdateInfo {
  version: string;
  body: string;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

let pendingUpdate: Update | null = null;

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    pendingUpdate = await check();
    return pendingUpdate ? { version: pendingUpdate.version, body: pendingUpdate.body ?? '' } : null;
  } catch {
    return null;
  }
}

export async function installUpdate(onProgress: (progress: UpdateProgress) => void): Promise<boolean> {
  if (!isTauriRuntime() || !pendingUpdate) return false;
  let downloaded = 0;
  let total: number | null = null;
  await pendingUpdate.downloadAndInstall((event) => {
    if (event.event === 'Started') total = event.data.contentLength ?? null;
    if (event.event === 'Progress') downloaded += event.data.chunkLength;
    onProgress({ downloaded, total });
  });
  return true;
}

export async function restartApp(): Promise<void> {
  if (isTauriRuntime()) await relaunch();
}
