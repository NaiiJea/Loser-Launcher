import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Layers,
  Boxes,
  Package,
  Shirt,
  Images,
  Terminal,
  Settings,
  User,
  Check,
  LogIn,
  Grid2x2,
  Sparkles,
} from 'lucide-react';
import type { Account, LaunchState, NavTab, UiStyle } from '../types/launcher';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  accounts: Account[];
  activeAccount: Account | null;
  onSwitchAccount: (accountId: string) => void;
  onOpenMsLogin: () => void;
  uiStyle: UiStyle;
  onToggleUiStyle: () => void;
  launchState: LaunchState;
  errorCount: number;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Play }> = [
  { id: 'home', label: 'PLAY', icon: Play },
  { id: 'instances', label: 'PROFILES', icon: Layers },
  { id: 'packs', label: 'PACKS', icon: Boxes },
  { id: 'mods', label: 'MODS', icon: Package },
  { id: 'skins', label: 'SKINS', icon: Shirt },
  { id: 'media', label: 'MEDIA', icon: Images },
  { id: 'console', label: 'CONSOLE', icon: Terminal },
  { id: 'settings', label: 'SETTINGS', icon: Settings },
];

export function PlayerAvatar({ username, size = 32 }: { username: string; size?: number }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [username]);

  if (failed || !username) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-400 border border-white/[0.1]"
      >
        <User className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={`https://mc-heads.net/avatar/${encodeURIComponent(username)}/64`}
      alt={username}
      width={size}
      height={size}
      style={{ width: size, height: size, imageRendering: 'pixelated' }}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-lg border border-white/[0.12] bg-zinc-900 object-cover"
    />
  );
}

export function AccountBadge({ accountType }: { accountType: Account['accountType'] }) {
  const online = accountType === 'Microsoft';
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-[1px] font-mono-code text-[9.5px] font-medium uppercase tracking-wider leading-tight ${
        online
          ? 'bg-[#10B981]/15 text-[#10B981]'
          : 'bg-white/[0.07] text-zinc-400'
      }`}
    >
      {online ? 'ONLINE' : 'OFFLINE'}
    </span>
  );
}

export function Sidebar({
  activeTab,
  onSelectTab,
  accounts,
  activeAccount,
  onSwitchAccount,
  onOpenMsLogin,
  uiStyle,
  onToggleUiStyle,
  launchState,
  errorCount,
}: SidebarProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [popoverOpen]);

  const isOnline = activeAccount?.accountType === 'Microsoft';
  const isPixel = uiStyle === 'pixel';

  return (
    <aside className="ll-rail relative z-30 flex h-full w-[64px] shrink-0 flex-col items-center">
      {/* Top geometric L logo mark */}
      <div
        data-tauri-drag-region
        className="flex h-14 w-full shrink-0 items-center justify-center"
      >
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.04] border border-white/[0.1] hover:border-[var(--ll-accent)]/60 transition-colors cursor-pointer"
          aria-label="Loser Launcher"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <rect x="6" y="4" width="4.5" height="16" rx="1" fill="var(--ll-accent)" />
            <rect x="6" y="15.5" width="12.5" height="4.5" rx="1" fill="var(--ll-accent-active)" />
          </svg>
        </button>
      </div>

      {/* Middle 8 icon-only nav items */}
      <nav
        className="flex flex-1 flex-col items-center justify-center gap-1 w-full"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <div key={item.id} className="group relative flex w-full items-center justify-center">
              <span
                className={`absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[2.5px] rounded-r-full transition-all duration-150 ${
                  active ? 'bg-[var(--ll-accent)] opacity-100' : 'bg-transparent opacity-0'
                }`}
              />
              <button
                id={`nav-${item.id}`}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-white/[0.09] text-[var(--ll-accent)]'
                    : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
                aria-label={item.label}
              >
                <Icon className="h-[17px] w-[17px]" strokeWidth={active ? 2.2 : 1.8} />
                {item.id === 'console' && errorCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#EF4444]" />
                )}
                {item.id === 'home' && launchState.state === 'Running' && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#10B981]" />
                )}
              </button>

              <div className="glass-popover pointer-events-none absolute left-[62px] z-50 whitespace-nowrap rounded-md px-2.5 py-1 font-mono-code text-[10px] font-semibold tracking-[0.12em] text-zinc-100 opacity-0 translate-x-[-4px] group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150">
                {item.label}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom quick style toggle + compact avatar */}
      <div className="flex w-full shrink-0 flex-col items-center gap-2 pb-3">
        <div className="group relative flex items-center justify-center">
          <button
            id="sidebar-style-toggle"
            type="button"
            onClick={onToggleUiStyle}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              isPixel
                ? 'accent-tint'
                : 'border-white/[0.08] bg-white/[0.03] text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.07]'
            }`}
            aria-label={isPixel ? 'Switch to Modern style' : 'Switch to Pixel style'}
          >
            {isPixel ? <Grid2x2 className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
          </button>
          <div className="glass-popover pointer-events-none absolute left-[52px] z-50 whitespace-nowrap rounded-md px-2 py-1 font-mono-code text-[10px] font-semibold tracking-[0.12em] text-zinc-100 opacity-0 translate-x-[-4px] group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150">
            {isPixel ? 'MODERN' : 'PIXEL'}
          </div>
        </div>

        <div className="relative flex items-center justify-center" ref={popoverRef}>
          {popoverOpen && (
            <div className="glass-popover absolute bottom-0 left-[56px] z-50 w-[236px] rounded-xl p-2">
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
                        setPopoverOpen(false);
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
                  id="popover-ms-login-btn"
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onOpenMsLogin();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ll-accent)] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  + MICROSOFT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onSelectTab('settings');
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11.5px] uppercase tracking-[0.06em] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100 transition-colors cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" />
                  SETTINGS
                </button>
              </div>
            </div>
          )}

          <button
            id="sidebar-account-btn"
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            className="relative rounded-lg focus:outline-none hover:ring-2 hover:ring-[var(--ll-accent)]/60 transition-all cursor-pointer"
            aria-expanded={popoverOpen}
            aria-label="Account switcher"
            title={
              activeAccount
                ? `${activeAccount.username} (${isOnline ? 'ONLINE' : 'OFFLINE'})`
                : 'ACCOUNTS'
            }
          >
            <PlayerAvatar username={activeAccount?.username ?? ''} size={36} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0A0A0D] ${
                isOnline ? 'bg-[#10B981]' : 'bg-zinc-500'
              }`}
            />
          </button>
        </div>
      </div>
    </aside>
  );
}
