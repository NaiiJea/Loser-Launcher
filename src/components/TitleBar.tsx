import { useEffect, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import {
  Minus,
  Square,
  X,
  ChevronDown,
  Check,
  LogIn,
  Settings,
  Layers,
  Loader2,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { AccountBadge, PlayerAvatar } from './Sidebar';
import type { UpdateInfo } from '../lib/updater';
import type {
  Account,
  DownloadProgressEvent,
  LaunchState,
  NavTab,
} from '../types/launcher';

interface TitleBarProps {
  update: UpdateInfo | null; updating: boolean; progress: number; installed: boolean;
  onInstall: () => void; onRestart: () => void;
  instancesCount: number;
  accounts: Account[];
  activeAccount: Account | null;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  onSelectTab: (tab: NavTab) => void;
  onSwitchAccount: (accountId: string) => void;
  onOpenMsLogin: () => void;
}

export function TitleBar({
  update, updating, progress, installed, onInstall, onRestart,
  instancesCount,
  accounts,
  activeAccount,
  launchState,
  downloadProgress,
  onSelectTab,
  onSwitchAccount,
  onOpenMsLogin,
}: TitleBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const isOnline = activeAccount?.accountType === 'Microsoft';
  const isDownloading = launchState.state === 'Downloading';
  const isRunning = launchState.state === 'Running';
  const pct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  return (
    <header
      data-tauri-drag-region
      className="ll-topbar relative z-40 flex h-12 shrink-0 items-center justify-between gap-3 px-4 select-none"
    >
      {/* Left: Wordmark + version tag */}
      <div data-tauri-drag-region className="flex items-center gap-2.5 min-w-0">
        <span
          data-tauri-drag-region
          className="font-display text-[13px] font-extrabold uppercase tracking-[0.18em] text-white whitespace-nowrap"
        >
          LOSER LAUNCHER
        </span>
        {appVersion && (
          <span
            data-tauri-drag-region
            className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-[1px] font-mono-code text-[9.5px] font-medium tracking-wider text-zinc-400"
          >
            v{appVersion}
          </span>
        )}
      </div>

      {/* Center: Misty-style live activity capsule (only during download/run) */}
      {updating ? <span className="glass-pill px-3 py-1 font-mono-code text-[10px]">Updating v{update?.version} • {progress}%</span> : installed ? <button type="button" onClick={onRestart} className="accent-btn rounded-full px-3 py-1 font-mono-code text-[10px]">RESTART</button> : update ? <div className="relative"><button type="button" onClick={() => setMenuOpen(!menuOpen)} className="accent-btn rounded-full px-3 py-1 font-mono-code text-[10px]">UPDATE v{update.version}</button>{menuOpen && <div className="glass-popover absolute left-1/2 top-full z-50 mt-2 w-64 -translate-x-1/2 rounded-xl p-3"><p>v{update.version}</p>{update.body && <p className="mt-2 text-xs text-zinc-400">{update.body}</p>}<button onClick={onInstall} className="accent-btn mt-3 w-full rounded py-1 font-mono-code text-xs">INSTALL</button></div>}</div> : (isDownloading || isRunning) && (
        <button
          id="topbar-activity-pill"
          type="button"
          onClick={() => onSelectTab('console')}
          className="glass-pill hidden md:inline-flex h-7 max-w-[290px] items-center gap-2 rounded-full px-3 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-200 hover:border-[var(--ll-accent)]/50 transition-colors cursor-pointer"
        >
          {isDownloading ? (
            <>
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--ll-accent)]" />
              <span className="truncate">
                {downloadProgress ? `${downloadProgress.stage} ${pct}%` : 'PREPARING...'}
              </span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981] animate-pulse" />
              <span className="truncate">RUNNING</span>
            </>
          )}
        </button>
      )}

      {/* Right: Profile count pill, account switcher pill, window controls */}
      <div className="flex items-center gap-2">
        <button
          id="topbar-profiles-pill"
          type="button"
          onClick={() => onSelectTab('instances')}
          className="hidden sm:inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
        >
          <Layers className="h-3 w-3 text-zinc-400" />
          <span>{instancesCount} PROFILES</span>
        </button>

        <div className="relative" ref={menuRef}>
          <button
            id="topbar-account-btn"
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-7 items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] pl-1 pr-2 text-zinc-200 hover:bg-white/[0.08] hover:border-white/[0.18] transition-colors cursor-pointer"
            aria-expanded={menuOpen}
            aria-label="Account switcher"
          >
            <div className="relative flex items-center">
              <PlayerAvatar username={activeAccount?.username ?? ''} size={20} />
              <span
                className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[#09090D] ${
                  isOnline ? 'bg-[#10B981]' : 'bg-zinc-500'
                }`}
              />
            </div>
            <span className="max-w-[116px] truncate font-mono-code text-[10.5px] font-semibold tracking-wide">
              {activeAccount?.username ?? 'ACCOUNTS'}
            </span>
            <ChevronDown
              className={`h-3 w-3 text-zinc-400 transition-transform duration-150 ${
                menuOpen ? 'rotate-180 text-[var(--ll-accent)]' : ''
              }`}
            />
          </button>

          {menuOpen && (
            <div className="glass-popover absolute right-0 top-full z-50 mt-2 w-[236px] rounded-xl p-2">
              <div className="px-2 py-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                ACCOUNTS
              </div>
              <div className="max-h-[190px] overflow-y-auto space-y-0.5 mt-0.5">
                {accounts.length === 0 ? (
                  <div className="px-2 py-2.5 text-[11.5px] text-zinc-500">NONE</div>
                ) : (
                  accounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        onSwitchAccount(acc.id);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        acc.isActive
                          ? 'bg-white/[0.08] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      <PlayerAvatar username={acc.username} size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium leading-tight">
                          {acc.username}
                        </div>
                        <div className="mt-0.5">
                          <AccountBadge accountType={acc.accountType} />
                        </div>
                      </div>
                      {acc.isActive && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ll-accent)]" />
                      )}
                    </button>
                  ))
                )}
              </div>

              <div className="mt-1.5 border-t border-white/[0.08] pt-1.5 space-y-0.5">
                <button
                  id="topbar-ms-login-btn"
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenMsLogin();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ll-accent)] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  + MICROSOFT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSelectTab('settings');
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] uppercase tracking-[0.06em] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" />
                  SETTINGS
                </button>
              </div>
            </div>
          )}
        </div>

        <span className="h-4 w-px bg-white/[0.1] mx-0.5" aria-hidden="true" />

        <div className="flex items-center">
          <button
            type="button"
            onClick={() => api.minimizeWindow()}
            className="flex h-7 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors cursor-pointer"
            aria-label="Minimize"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => api.toggleMaximizeWindow()}
            className="flex h-7 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors cursor-pointer"
            aria-label="Maximize"
          >
            <Square className="h-2.5 w-2.5" />
          </button>
          <button
            type="button"
            onClick={() => api.closeWindow()}
            className="flex h-7 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-[#EF4444]/85 hover:text-white transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

