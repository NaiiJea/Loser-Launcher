import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Layers,
  Boxes,
  Package,
  Terminal,
  Settings,
  User,
  Check,
  LogIn,
} from 'lucide-react';
import { BentoCard } from './BentoCard';
import type { Account, LaunchState, NavTab } from '../types/launcher';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  accounts: Account[];
  activeAccount: Account | null;
  onSwitchAccount: (accountId: string) => void;
  onOpenMsLogin: () => void;
  launchState: LaunchState;
  errorCount: number;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Play }> = [
  { id: 'home', label: 'PLAY', icon: Play },
  { id: 'instances', label: 'PROFILES', icon: Layers },
  { id: 'packs', label: 'PACKS', icon: Boxes },
  { id: 'mods', label: 'MODS', icon: Package },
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
        className="flex shrink-0 items-center justify-center rounded-[10px] border border-white/[0.12] bg-white/[0.05] text-zinc-400"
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
      className="shrink-0 rounded-[10px] border border-white/[0.14] bg-zinc-900 object-cover"
    />
  );
}

export function AccountBadge({ accountType }: { accountType: Account['accountType'] }) {
  const online = accountType === 'Microsoft';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-wider leading-tight ${
        online ? 'bg-white/[0.1] text-white' : 'bg-white/[0.04] text-zinc-400'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          online ? 'bg-[#34d399]' : 'border border-zinc-500 bg-transparent'
        }`}
      />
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

  return (
    <BentoCard
      as="aside"
      className="relative z-30 flex h-full w-[64px] shrink-0 flex-col items-center justify-between py-3"
    >
      {/* 6 monochrome navigation icons */}
      <nav
        className="flex flex-1 flex-col items-center justify-center gap-1.5 w-full"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <div key={item.id} className="group relative flex w-full items-center justify-center">
              <span
                className={`absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[2.5px] rounded-r-full transition-all duration-150 ${
                  active
                    ? 'bg-white opacity-100 shadow-[0_0_10px_rgba(255,255,255,0.55)]'
                    : 'bg-transparent opacity-0'
                }`}
              />
              <button
                id={`nav-${item.id}`}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
                  active
                    ? 'border-white/30 bg-white/[0.1] text-white'
                    : 'border-transparent text-zinc-500 hover:bg-white/[0.06] hover:text-white'
                }`}
                aria-label={item.label}
              >
                <Icon className="h-[17px] w-[17px]" strokeWidth={active ? 2.1 : 1.75} />
                {item.id === 'console' && errorCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#f87171]" />
                )}
                {item.id === 'home' && launchState.state === 'Running' && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#34d399] animate-pulse" />
                )}
              </button>

              <div className="bento-popover pointer-events-none absolute left-[68px] z-50 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] text-zinc-100 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150">
                {item.label}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom compact player head avatar switcher */}
      <div className="flex w-full shrink-0 flex-col items-center pt-2">
        <div className="relative flex items-center justify-center" ref={popoverRef}>
          {popoverOpen && (
            <div className="bento-popover absolute bottom-0 left-[60px] z-50 w-[236px] p-2">
              <div className="px-2 py-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                ACCOUNTS
              </div>
              <div className="max-h-[190px] overflow-y-auto space-y-0.5 mt-0.5">
                {accounts.length === 0 ? (
                  <div className="px-2 py-2.5 text-[11px] text-zinc-500">NONE</div>
                ) : (
                  accounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        onSwitchAccount(acc.id);
                        setPopoverOpen(false);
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
                    setPopoverOpen(false);
                    onOpenMsLogin();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  MICROSOFT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onSelectTab('settings');
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-[10.5px] uppercase tracking-[0.08em] text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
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
            className="relative rounded-[10px] focus:outline-none hover:ring-2 hover:ring-white/35 transition-all cursor-pointer"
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
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0e0e10] ${
                isOnline ? 'bg-[#34d399]' : 'border border-zinc-400 bg-[#0e0e10]'
              }`}
            />
          </button>
        </div>
      </div>
    </BentoCard>
  );
}
