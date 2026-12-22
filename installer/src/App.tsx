import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  ExistingInstallInfo,
  InstallerErrorPayload,
  InstallResult,
  ProgressEvent,
  ReleaseInfo,
} from './types';

type ErrorOrigin = 'init' | 'install' | 'launch';

function formatError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const payload = err as InstallerErrorPayload;
    if (payload.code && payload.message) {
      return `${payload.message} (${payload.code})`;
    }
    if (payload.message) return payload.message;
  }
  return 'An unexpected error occurred.';
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function normalizeVersion(raw?: string | null): string {
  return (raw ?? '').trim().replace(/^v/i, '').toLowerCase();
}

function formatVersionTag(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed : `v${trimmed}`;
}

function getProgressHeadline(progress: ProgressEvent | null): string {
  if (!progress) return 'Preparing…';
  const msg = progress.message.toLowerCase();
  if (msg.includes('fetching')) return 'Fetching release…';
  if (msg.includes('shortcut')) return 'Creating shortcuts…';
  if (msg.includes('register')) return 'Finalizing setup…';
  if (progress.stage === 'verifying') return 'Verifying integrity…';
  if (progress.stage === 'downloading') return 'Downloading…';
  if (progress.stage === 'installing') return 'Installing…';
  if (progress.stage === 'complete') return 'Complete';
  return 'Installing…';
}

function compactPath(path: string): string {
  if (!path) return 'Default directory';
  return path.replace(/\\+$/, '');
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}

function ToggleSwitch({ checked, onChange, disabled, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex items-center gap-2 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={`relative inline-flex h-[15px] w-[26px] shrink-0 items-center rounded-full border transition-all duration-150 ${
          checked
            ? 'border-white/90 bg-white'
            : 'border-white/[0.14] bg-white/[0.06] group-hover:border-white/[0.24]'
        }`}
      >
        <span
          className={`inline-block h-[9px] w-[9px] rounded-full transition-transform duration-150 ${
            checked
              ? 'translate-x-[13px] bg-[#09090b]'
              : 'translate-x-[2px] bg-zinc-400 group-hover:bg-zinc-200'
          }`}
        />
      </span>
      <span className={checked ? 'text-zinc-200' : 'text-zinc-400'}>{label}</span>
    </button>
  );
}

export default function App() {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [existing, setExisting] = useState<ExistingInstallInfo | null>(null);
  const [installDir, setInstallDir] = useState('');
  const [createDesktopShortcut, setCreateDesktopShortcut] = useState(true);
  const [createStartMenuShortcut, setCreateStartMenuShortcut] = useState(true);
  const [editingPath, setEditingPath] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [installResult, setInstallResult] = useState<InstallResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorOrigin, setErrorOrigin] = useState<ErrorOrigin>('init');

  const pathInputRef = useRef<HTMLInputElement>(null);

  const loadState = useCallback(async (isMounted?: () => boolean) => {
    setInitializing(true);
    setError(null);
    try {
      const defaultDir = await invoke<string>('get_default_install_dir');
      if (isMounted && !isMounted()) return;
      setInstallDir(defaultDir);

      const [existingInfo, latestRelease] = await Promise.all([
        invoke<ExistingInstallInfo>('check_existing_install', { installDir: defaultDir }),
        invoke<ReleaseInfo>('fetch_latest_release'),
      ]);
      if (isMounted && !isMounted()) return;
      setExisting(existingInfo);
      setRelease(latestRelease);
    } catch (err) {
      if (!isMounted || isMounted()) {
        setError(formatError(err));
        setErrorOrigin('init');
      }
    } finally {
      if (!isMounted || isMounted()) {
        setInitializing(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;

    void loadState(() => active);

    const unlistenPromise = listen<ProgressEvent>('install-progress', (event) => {
      if (active) setProgress(event.payload);
    });

    return () => {
      active = false;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [loadState]);

  useEffect(() => {
    if (editingPath && pathInputRef.current) {
      pathInputRef.current.focus();
      pathInputRef.current.select();
    }
  }, [editingPath]);

  const handleInstall = async () => {
    if (busy || !installDir.trim()) return;
    setEditingPath(false);
    setBusy(true);
    setError(null);
    setInstallResult(null);
    setProgress({ stage: 'downloading', percent: 0, message: 'Fetching latest release info...' });
    try {
      const result = await invoke<InstallResult>('install_launcher', {
        installDir,
        createDesktopShortcut,
        createStartMenuShortcut,
      });
      setInstallResult(result);
      const updated = await invoke<ExistingInstallInfo>('check_existing_install', {
        installDir: result.installDir,
      });
      setExisting(updated);
    } catch (err) {
      setError(formatError(err));
      setErrorOrigin('install');
    } finally {
      setBusy(false);
    }
  };

  const handleLaunch = async () => {
    setError(null);
    try {
      await invoke('launch_launcher', { installDir });
    } catch (err) {
      setError(formatError(err));
      setErrorOrigin('launch');
    }
  };

  const handleRetry = () => {
    if (errorOrigin === 'install') {
      void handleInstall();
    } else if (errorOrigin === 'launch') {
      void handleLaunch();
    } else {
      void loadState();
    }
  };

  const appWindow = getCurrentWindow();

  const isUpToDate =
    Boolean(existing?.installed) &&
    Boolean(release?.tag) &&
    Boolean(existing?.version) &&
    normalizeVersion(existing?.version) === normalizeVersion(release?.tag);

  const isComplete = Boolean(installResult) && !busy && !error;
  const isWorking = busy;

  const progressPercent = progress
    ? Math.min(100, Math.max(0, Math.round(progress.percent)))
    : 0;

  const targetVersionLabel = release?.tag
    ? formatVersionTag(release.tag)
    : initializing
      ? 'Checking release…'
      : 'Latest release';

  const statusBadgeText = existing?.installed
    ? isUpToDate
      ? 'Up to date'
      : existing.version
        ? `Installed ${formatVersionTag(existing.version)}`
        : 'Installed'
    : null;

  return (
    <div className="installer-backdrop flex h-screen w-screen flex-col overflow-hidden border border-white/[0.08] text-zinc-100">
      {/* Minimal Transparent Title Bar */}
      <header
        data-tauri-drag-region
        onMouseDown={(e) => {
          if (e.button === 0) void appWindow.startDragging();
        }}
        className="flex h-9 shrink-0 items-center justify-between px-3.5"
      >
        <span className="pointer-events-none text-[10px] font-semibold tracking-[0.22em] text-zinc-500">
          LOSER
        </span>
        <div
          className="flex items-center gap-0.5"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => void appWindow.minimize()}
            aria-label="Minimize"
            className="flex h-6 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M1.5 5H8.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => void appWindow.close()}
            aria-label="Close"
            className="flex h-6 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-red-500/20 hover:text-red-200"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path
                d="M2 2L8 8M8 2L2 8"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 flex-col justify-between px-7 pt-2 pb-6">
        {/* Top Brand Identity */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <img
              src="/ll-logo.png"
              alt="Loser Launcher"
              draggable={false}
              className="h-9 w-auto shrink-0 object-contain"
            />
            <div className="min-w-0">
              <h1 className="text-[17px] leading-none font-bold tracking-[0.16em] text-white">
                LOSER
              </h1>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-400">
                <span className="truncate tabular-nums">{targetVersionLabel}</span>
                {release?.assetSize ? (
                  <>
                    <span className="h-0.5 w-0.5 rounded-full bg-zinc-600" />
                    <span className="shrink-0 tabular-nums text-zinc-500">
                      {formatBytes(release.assetSize)}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {statusBadgeText && !isComplete && !isWorking && (
            <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[10px] font-medium tracking-wide text-zinc-300 tabular-nums">
              {statusBadgeText}
            </span>
          )}
        </div>

        {/* Center Dynamic Zone */}
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2.5 py-3">
          {isComplete && installResult ? (
            <div className="animate-fade-in flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-6 text-center">
              <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M3.5 8.2L6.6 11.3L12.5 4.8"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="text-[14px] font-semibold tracking-tight text-white">Ready to play</p>
              <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                Loser Launcher {formatVersionTag(installResult.version)} is installed.
              </p>
            </div>
          ) : isWorking ? (
            <div className="animate-fade-in rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[12px] font-medium text-zinc-100">
                  {getProgressHeadline(progress)}
                </span>
                <span className="shrink-0 text-[12px] font-semibold text-white tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <div className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="progress-shimmer relative h-full overflow-hidden rounded-full bg-white transition-[width] duration-200 ease-out"
                  style={{ width: `${Math.max(2, progressPercent)}%` }}
                />
              </div>
              <p className="mt-2 truncate text-[10.5px] text-zinc-500 tabular-nums">
                {progress?.message ?? 'Initializing installation…'}
              </p>
            </div>
          ) : (
            <div className="animate-fade-in rounded-xl border border-white/[0.08] bg-white/[0.04]">
              {/* Install Path Row */}
              <div className="flex items-center gap-2.5 px-3.5 py-2.5">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className="shrink-0 text-zinc-500"
                >
                  <path
                    d="M2 4.5C2 3.67 2.67 3 3.5 3H6.2L7.7 4.7H12.5C13.33 4.7 14 5.37 14 6.2V11.5C14 12.33 13.33 13 12.5 13H3.5C2.67 13 2 12.33 2 11.5V4.5Z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                </svg>
                {editingPath ? (
                  <input
                    ref={pathInputRef}
                    type="text"
                    value={installDir}
                    onChange={(e) => setInstallDir(e.target.value)}
                    onBlur={() => setEditingPath(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        setEditingPath(false);
                      }
                    }}
                    className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-600"
                    placeholder="Install directory"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingPath(true)}
                    title={installDir}
                    className="min-w-0 flex-1 truncate text-left text-[11px] text-zinc-300 transition-colors hover:text-white"
                  >
                    {compactPath(installDir)}
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setEditingPath((prev) => !prev)}
                  className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-zinc-400 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-zinc-100"
                >
                  {editingPath ? 'Done' : 'Change'}
                </button>
              </div>

              <div className="mx-3.5 h-px bg-white/[0.06]" />

              {/* Shortcut Toggles Row */}
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <ToggleSwitch
                  checked={createDesktopShortcut}
                  onChange={setCreateDesktopShortcut}
                  label="Desktop shortcut"
                />
                <ToggleSwitch
                  checked={createStartMenuShortcut}
                  onChange={setCreateStartMenuShortcut}
                  label="Start Menu"
                />
              </div>
            </div>
          )}

          {/* Compact Inline Error Banner */}
          {error && (
            <div className="animate-fade-in flex items-center justify-between gap-2.5 rounded-lg border border-red-500/25 bg-red-950/35 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className="shrink-0 text-red-400"
                >
                  <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M8 5V8.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  <circle cx="8" cy="11" r="0.7" fill="currentColor" />
                </svg>
                <p
                  title={error}
                  className="min-w-0 truncate text-[10.5px] leading-tight text-red-200/90"
                >
                  {error}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                className="shrink-0 rounded-md border border-red-400/25 bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-100 transition-colors hover:bg-red-500/25"
              >
                Retry
              </button>
            </div>
          )}
        </div>

        {/* Bottom Primary Action Bar */}
        <footer className="flex shrink-0 items-center justify-between gap-3">
          <p className="min-w-0 truncate text-[10.5px] text-zinc-500">
            {isComplete
              ? 'Setup closes when launching'
              : isWorking
                ? 'Please keep this window open'
                : error
                  ? 'Action could not complete'
                  : existing?.installed
                    ? isUpToDate
                      ? 'Latest version installed'
                      : 'Update available'
                    : initializing
                      ? 'Preparing installer…'
                      : 'Windows 10 / 11 · x64'}
          </p>

          <div className="flex shrink-0 items-center gap-2">
            {isComplete ? (
              <>
                <button
                  type="button"
                  onClick={() => void appWindow.close()}
                  className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-[12px] font-medium text-zinc-300 transition-colors hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-white"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void handleLaunch()}
                  className="rounded-lg bg-white px-5 py-2 text-[12px] font-semibold text-[#09090b] shadow-[0_1px_12px_rgba(255,255,255,0.12)] transition-all hover:bg-zinc-100 active:scale-[0.98]"
                >
                  Launch
                </button>
              </>
            ) : isWorking ? (
              <button
                type="button"
                disabled
                className="flex cursor-not-allowed items-center gap-2 rounded-lg bg-white/80 px-5 py-2 text-[12px] font-semibold text-[#09090b] opacity-75"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className="animate-spin-smooth"
                >
                  <circle
                    cx="8"
                    cy="8"
                    r="6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeOpacity="0.25"
                  />
                  <path
                    d="M14 8a6 6 0 0 0-6-6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
                Installing…
              </button>
            ) : isUpToDate ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  disabled={!installDir.trim()}
                  className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-[12px] font-medium text-zinc-300 transition-colors hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Reinstall
                </button>
                <button
                  type="button"
                  onClick={() => void handleLaunch()}
                  className="rounded-lg bg-white px-5 py-2 text-[12px] font-semibold text-[#09090b] shadow-[0_1px_12px_rgba(255,255,255,0.12)] transition-all hover:bg-zinc-100 active:scale-[0.98]"
                >
                  Launch
                </button>
              </>
            ) : (
              <>
                {existing?.installed && (
                  <button
                    type="button"
                    onClick={() => void handleLaunch()}
                    className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-[12px] font-medium text-zinc-300 transition-colors hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-white"
                  >
                    Launch
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  disabled={!installDir.trim()}
                  className="rounded-lg bg-white px-5 py-2 text-[12px] font-semibold text-[#09090b] shadow-[0_1px_12px_rgba(255,255,255,0.12)] transition-all hover:bg-zinc-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {existing?.installed ? 'Update' : 'Install'}
                </button>
              </>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}
