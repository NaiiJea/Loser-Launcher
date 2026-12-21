import { useEffect, useState } from 'react';
import { Minus, Square, X, Loader2 } from 'lucide-react';
import { api } from '../lib/tauri';
import type {
  DownloadProgressEvent,
  LaunchState,
  NavTab,
  SignatureProgressEvent,
} from '../types/launcher';

interface TitleBarProps {
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  packProgress: Record<string, SignatureProgressEvent>;
  onSelectTab: (tab: NavTab) => void;
  onOpenPalette: () => void;
}

export function TitleBar({
  launchState,
  downloadProgress,
  packProgress,
  onSelectTab,
  onOpenPalette,
}: TitleBarProps) {
  const [appVersion, setAppVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAppVersion()
      .then((ver) => {
        if (!cancelled) setAppVersion(ver);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isDownloading = launchState.state === 'Downloading';
  const isRunning = launchState.state === 'Running';
  const activePack = Object.values(packProgress).find((p) => !p.done) ?? null;

  const pct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  const showStatusPill = isDownloading || isRunning || Boolean(activePack);

  return (
    <header
      data-tauri-drag-region
      className="relative z-40 flex h-10 shrink-0 items-center justify-between gap-3 px-3 select-none"
    >
      {/* Left: Pure typographic wordmark + version tag */}
      <div data-tauri-drag-region className="flex items-center gap-2 min-w-0 pl-1">
        <span
          data-tauri-drag-region
          className="text-[11px] font-bold uppercase tracking-[0.22em] text-zinc-100 whitespace-nowrap"
        >
          LOSER LAUNCHER
        </span>
        {appVersion && (
          <span
            data-tauri-drag-region
            className="text-[10px] font-medium tracking-wider text-zinc-500 tabular-nums"
          >
            v{appVersion}
          </span>
        )}
      </div>

      {/* Center: Dynamic frosted status pill only during active operations */}
      {showStatusPill && (
        <button
          id="topbar-activity-pill"
          type="button"
          onClick={() => onSelectTab(activePack && !isDownloading && !isRunning ? 'packs' : 'console')}
          className="bento-popover hidden sm:inline-flex h-6 max-w-[300px] items-center gap-2 rounded-full px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-100 hover:border-white/30 transition-colors cursor-pointer tabular-nums"
        >
          {isDownloading ? (
            <>
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
              <span className="truncate">
                {downloadProgress ? `${downloadProgress.stage} ${pct}%` : 'PREPARING'}
              </span>
            </>
          ) : activePack ? (
            <>
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
              <span className="truncate">{activePack.step || `INSTALLING ${activePack.percent}%`}</span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34d399] animate-pulse" />
              <span className="truncate">RUNNING</span>
            </>
          )}
        </button>
      )}

      {/* Right: CTRL K trigger + minimal window controls */}
      <div className="flex items-center gap-1.5">
        <button
          id="open-command-palette-btn"
          type="button"
          onClick={onOpenPalette}
          className="bento-btn-ghost hidden sm:inline-flex h-6 items-center px-2 rounded-[7px] text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-400 hover:text-white cursor-pointer"
          aria-label="Open command palette"
        >
          CTRL K
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              api.minimizeWindow().catch(() => {});
            }}
            className="flex h-7 w-8 items-center justify-center rounded-[8px] text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
            aria-label="Minimize"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              api.toggleMaximizeWindow().catch(() => {});
            }}
            className="flex h-7 w-8 items-center justify-center rounded-[8px] text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
            aria-label="Maximize"
          >
            <Square className="h-2.5 w-2.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              api.closeWindow().catch(() => {});
            }}
            className="flex h-7 w-8 items-center justify-center rounded-[8px] text-zinc-400 hover:bg-red-500/80 hover:text-white transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
