import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  LogIn,
  Minus,
  Search,
  Settings,
  Square,
  X,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { AccountBadge, PlayerAvatar } from './Sidebar';
import type {
  Account,
  DownloadProgressEvent,
  LaunchState,
  NavTab,
  SignatureProgressEvent,
} from '../types/launcher';

interface TitleBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  accounts: Account[];
  activeAccount: Account | null;
  onSwitchAccount: (accountId: string) => void;
  onOpenMsLogin: () => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  packProgress: Record<string, SignatureProgressEvent>;
  errorCount: number;
  onOpenPalette: () => void;
}

const TOP_NAV_TABS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Play' },
  { id: 'instances', label: 'Profiles' },
  { id: 'packs', label: 'Packs' },
  { id: 'mods', label: 'Mods' },
  { id: 'console', label: 'Console' },
];

export function TitleBar({
  activeTab,
  onSelectTab,
  accounts,
  activeAccount,
  onSwitchAccount,
  onOpenMsLogin,
  launchState,
  downloadProgress,
  packProgress,
  errorCount,
  onOpenPalette,
}: TitleBarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const onDocClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [accountMenuOpen]);

  const isDownloading = launchState.state === 'Downloading';
  const isRunning = launchState.state === 'Running';
  const activePack = Object.values(packProgress).find((p) => !p.done) ?? null;
  const isOnline = activeAccount?.accountType === 'Microsoft';
  const isHome = activeTab === 'home';

  const pct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  const showStatusPill = isDownloading || isRunning || Boolean(activePack);

  return (
    <header
      data-tauri-drag-region
      className={`fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between gap-4 px-5 select-none transition-colors duration-200 ${
        isHome
          ? 'bg-transparent'
          : 'bg-[#050505]/75 backdrop-blur-xl border-b border-white/[0.06]'
      }`}
    >
      {/* Left: Custom LL monogram + LOSER wordmark + subtle live activity pill */}
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.26em] text-white hover:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Go to Play"
        >
          <img
            src="/ll-logo.png"
            alt="Loser Launcher"
            draggable={false}
            className="h-[18px] w-auto shrink-0 object-contain pointer-events-none"
          />
          <span>LOSER</span>
        </button>

        {showStatusPill && (
          <button
            id="topbar-activity-pill"
            type="button"
            onClick={() =>
              onSelectTab(activePack && !isDownloading && !isRunning ? 'packs' : 'console')
            }
            className="hidden lg:inline-flex h-6 max-w-[210px] items-center gap-1.5 rounded-full border border-white/[0.16] bg-black/55 backdrop-blur-md px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-100 hover:border-white/30 transition-colors cursor-pointer tabular-nums"
          >
            {isDownloading ? (
              <>
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
                <span className="truncate">
                  {downloadProgress ? `${downloadProgress.stage} ${pct}%` : 'Preparing'}
                </span>
              </>
            ) : activePack ? (
              <>
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
                <span className="truncate">
                  {activePack.step || `Installing ${activePack.percent}%`}
                </span>
              </>
            ) : (
              <>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34d399] animate-pulse" />
                <span className="truncate">Running</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Center: Navigation Tabs with crisp white underline */}
      <nav
        aria-label="Primary navigation"
        className="flex shrink-0 items-center gap-1 sm:gap-2"
      >
        {TOP_NAV_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`nav-${tab.id}`}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative inline-flex h-9 items-center px-3 text-[13px] font-medium tracking-[0.01em] transition-colors cursor-pointer ${
                active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <span className="whitespace-nowrap">{tab.label}</span>
              {tab.id === 'console' && errorCount > 0 && (
                <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-[#f87171]" />
              )}
              {tab.id === 'home' && isRunning && (
                <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-[#34d399] animate-pulse" />
              )}
              <span
                className={`pointer-events-none absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-white transition-all duration-150 ${
                  active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                }`}
              />
            </button>
          );
        })}
      </nav>

      {/* Right: Search (Ctrl+K), Settings, Avatar switcher, Window controls */}
      <div
        data-tauri-drag-region
        className="flex min-w-0 flex-1 items-center justify-end gap-1.5"
      >
        <button
          id="open-command-palette-btn"
          type="button"
          onClick={onOpenPalette}
          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
          aria-label="Open command palette (Ctrl+K)"
          title="Search (Ctrl+K)"
        >
          <Search className="h-[15px] w-[15px]" strokeWidth={1.9} />
        </button>

        <button
          id="nav-settings"
          type="button"
          onClick={() => onSelectTab('settings')}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-white/[0.16] text-white'
              : 'text-zinc-300 hover:bg-white/[0.1] hover:text-white'
          }`}
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="h-[15px] w-[15px]" strokeWidth={1.9} />
        </button>

        {/* Player avatar button with status dot + account switcher */}
        <div className="relative ml-0.5 mr-1" ref={accountMenuRef}>
          <button
            id="topbar-account-btn"
            type="button"
            onClick={() => setAccountMenuOpen((v) => !v)}
            className="relative flex h-8 w-8 items-center justify-center rounded-[9px] ring-1 ring-white/[0.16] hover:ring-white/40 transition-all cursor-pointer focus:outline-none"
            aria-expanded={accountMenuOpen}
            aria-label="Account switcher"
            title={
              activeAccount
                ? `${activeAccount.username} (${isOnline ? 'Online' : 'Offline'})`
                : 'Accounts'
            }
          >
            <PlayerAvatar username={activeAccount?.username ?? ''} size={28} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#08080a] ${
                isOnline ? 'bg-[#34d399]' : 'border border-zinc-400 bg-[#0e0e10]'
              }`}
            />
          </button>

          {accountMenuOpen && (
            <div className="bento-popover absolute right-0 top-full z-50 mt-2.5 w-[236px] p-2">
              <div className="px-2 py-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Accounts
              </div>
              <div className="mt-0.5 max-h-[190px] overflow-y-auto space-y-0.5">
                {accounts.length === 0 ? (
                  <div className="px-2 py-2.5 text-[11px] text-zinc-500">No accounts</div>
                ) : (
                  accounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        onSwitchAccount(acc.id);
                        setAccountMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        acc.isActive
                          ? 'bg-white/[0.1] text-white'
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
                      {acc.isActive && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                    </button>
                  ))
                )}
              </div>

              <div className="mt-1.5 border-t border-white/[0.09] pt-1.5 space-y-0.5">
                <button
                  id="popover-ms-login-btn"
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenMsLogin();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Microsoft Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onSelectTab('settings');
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-[10.5px] uppercase tracking-[0.08em] text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Settings
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Window Controls */}
        <div className="flex items-center gap-0.5 border-l border-white/[0.1] pl-1.5">
          <button
            type="button"
            onClick={() => {
              api.minimizeWindow().catch(() => {});
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[7px] text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
            aria-label="Minimize"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              api.toggleMaximizeWindow().catch(() => {});
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[7px] text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
            aria-label="Maximize"
          >
            <Square className="h-2.5 w-2.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              api.closeWindow().catch(() => {});
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[7px] text-zinc-300 hover:bg-red-500/80 hover:text-white transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
