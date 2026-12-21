import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Check,
  Plus,
  AlertTriangle,
  Terminal,
  Square,
  Play,
  FolderOpen,
  Package,
  LogIn,
  Download,
  Loader2,
  Layers,
} from 'lucide-react';
import { formatPlaytime } from '../lib/tauri';
import { getVersionBanner } from '../lib/versionBanners';
import { BentoCard } from '../components/BentoCard';
import { VersionBanner } from '../components/VersionBanner';
import { AccountBadge, PlayerAvatar } from '../components/Sidebar';
import type {
  Account,
  ConsoleLogEvent,
  DownloadProgressEvent,
  Instance,
  LaunchState,
  NavTab,
  SignaturePack,
  SignatureProgressEvent,
} from '../types/launcher';

interface HomeViewProps {
  instances: Instance[];
  selectedInstance: Instance | null;
  accounts: Account[];
  activeAccount: Account | null;
  packs: SignaturePack[];
  installingPackIds: Set<string>;
  packProgress: Record<string, SignatureProgressEvent>;
  logs: ConsoleLogEvent[];
  onSelectInstance: (id: string) => void;
  onSwitchAccount: (accountId: string) => void;
  onOpenMsLogin: () => void;
  onNewInstance: () => void;
  onInstallPack: (pack: SignaturePack) => void;
  onLaunch: (id: string) => void;
  onKill: () => void;
  onOpenFolder: (id: string) => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  onNavigate: (tab: NavTab) => void;
}

export function HomeView({
  instances,
  selectedInstance,
  accounts,
  activeAccount,
  packs,
  installingPackIds,
  packProgress,
  logs,
  onSelectInstance,
  onSwitchAccount,
  onOpenMsLogin,
  onNewInstance,
  onInstallPack,
  onLaunch,
  onKill,
  onOpenFolder,
  launchState,
  downloadProgress,
  onNavigate,
}: HomeViewProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!switcherOpen) return undefined;
    const onClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [switcherOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const onClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [accountMenuOpen]);

  const isDownloading =
    launchState.state === 'Downloading' &&
    Boolean(selectedInstance) &&
    launchState.instanceId === selectedInstance?.id;
  const isRunning =
    launchState.state === 'Running' &&
    Boolean(selectedInstance) &&
    launchState.instanceId === selectedInstance?.id;
  const isCrashed =
    launchState.state === 'Crashed' &&
    Boolean(selectedInstance) &&
    launchState.instanceId === selectedInstance?.id;
  const isBusy = launchState.state === 'Downloading' || launchState.state === 'Running';

  const progressPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  const stageLabel = downloadProgress
    ? `${downloadProgress.stage.toUpperCase()} ${progressPct}%`
    : 'STARTING';

  const isOnline = activeAccount?.accountType === 'Microsoft';
  const watermarkText = selectedInstance ? selectedInstance.mcVersion : '00';
  const heroBanner = selectedInstance ? getVersionBanner(selectedInstance.mcVersion) : null;
  const recentLogs = logs.slice(-3);

  const statusText = isRunning
    ? 'RUNNING'
    : isDownloading
      ? 'DOWNLOADING'
      : isCrashed
        ? 'CRASHED'
        : 'READY';

  return (
    <div className="grid h-full w-full grid-cols-12 grid-rows-[auto_1fr_auto] gap-3 overflow-hidden select-none">
      {/* Hero Launch Tile (Col 1-8, Row 1-2) */}
      <BentoCard
        as="section"
        className="relative col-span-12 md:col-span-8 row-span-2 flex min-h-0 flex-col justify-between overflow-hidden p-5"
      >
        {/* Oversized Typographic Version Watermark (fallback / depth layer) */}
        <span
          aria-hidden="true"
          className="pointer-events-none select-none absolute -right-2 -top-4 text-[128px] lg:text-[152px] font-extrabold leading-none tracking-tighter text-white/[0.035] tabular-nums"
        >
          {watermarkText}
        </span>

        {/* Official Version Banner Background (clipped cleanly to 18px tile radius) */}
        {heroBanner && (
          <VersionBanner
            src={heroBanner.src}
            fallbackSrc={heroBanner.fallbackSrc}
            scrim="hero"
            className="pointer-events-none absolute inset-0"
          />
        )}

        {/* Top Row: Monochrome State + Profile Switcher */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          {isCrashed ? (
            <button
              type="button"
              onClick={() => onNavigate('console')}
              className="inline-flex h-7 items-center gap-2 rounded-full border border-red-500/40 bg-[#08080a]/75 backdrop-blur-md px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
            >
              <AlertTriangle className="h-3 w-3 text-[#f87171]" />
              CRASHED
            </button>
          ) : (
            <div className="inline-flex h-7 items-center gap-2 rounded-full border border-white/[0.14] bg-[#08080a]/65 backdrop-blur-md px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-100">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isRunning
                    ? 'bg-[#34d399] animate-pulse'
                    : isDownloading
                      ? 'bg-[#fbbf24] animate-pulse'
                      : 'border border-zinc-400 bg-transparent'
                }`}
              />
              {statusText}
            </div>
          )}

          <div className="relative" ref={switcherRef}>
            <button
              id="launch-profile-switcher-btn"
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-2 rounded-[10px] border border-white/[0.14] bg-[#08080a]/65 backdrop-blur-md px-3 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-100 hover:bg-[#08080a]/85 hover:border-white/28 transition-colors cursor-pointer"
              aria-expanded={switcherOpen}
              aria-label="Switch profile"
            >
              <span className="max-w-[160px] truncate">
                {selectedInstance ? selectedInstance.name : 'SELECT PROFILE'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-150 ${
                  switcherOpen ? 'rotate-180 text-white' : ''
                }`}
              />
            </button>

            {switcherOpen && (
              <div className="bento-popover absolute right-0 top-full z-40 mt-2 w-[264px] p-2">
                <div className="max-h-[210px] overflow-y-auto space-y-1">
                  {instances.length === 0 ? (
                    <div className="px-2.5 py-2 text-[10.5px] uppercase text-zinc-500">
                      NO PROFILES
                    </div>
                  ) : (
                    instances.map((inst) => {
                      const active = selectedInstance?.id === inst.id;
                      return (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => {
                            onSelectInstance(inst.id);
                            setSwitcherOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/[0.1] text-white'
                              : 'text-zinc-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-semibold leading-tight">
                              {inst.name}
                            </div>
                            <div className="mt-0.5 text-[9.5px] uppercase tracking-wider text-zinc-400 tabular-nums">
                              {inst.mcVersion} · {inst.loader.toUpperCase()}
                            </div>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="mt-1.5 border-t border-white/[0.09] pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onNewInstance();
                    }}
                    className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    NEW PROFILE
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center Typography: Active Profile + Telemetry Pills (or Quick Pack Install Chips) */}
        <div className="relative z-10 my-auto flex flex-col items-start gap-3 py-4">
          {selectedInstance ? (
            <>
              <h1 className="max-w-full truncate text-3xl lg:text-4xl font-bold tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.65)]">
                {selectedInstance.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] tabular-nums">
                <span className="rounded-[10px] border border-white/[0.22] bg-[#08080a]/70 backdrop-blur-md px-2.5 py-1 text-white">
                  {selectedInstance.mcVersion}
                </span>
                <span className="rounded-[10px] border border-white/[0.14] bg-[#08080a]/65 backdrop-blur-md px-2.5 py-1 text-zinc-200">
                  {selectedInstance.loader.toUpperCase()}
                </span>
                <span className="rounded-[10px] border border-white/[0.14] bg-[#08080a]/65 backdrop-blur-md px-2.5 py-1 text-zinc-300">
                  {selectedInstance.ramMaxMb} MB
                </span>
                <span className="rounded-[10px] border border-white/[0.14] bg-[#08080a]/65 backdrop-blur-md px-2.5 py-1 text-zinc-300">
                  {selectedInstance.modCount} MODS
                </span>
              </div>
            </>
          ) : (
            <div className="w-full space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-zinc-400">
                <Layers className="h-4 w-4" strokeWidth={1.6} />
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold uppercase tracking-[0.08em] text-white">
                NO PROFILE
              </h1>
              {packs.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {packs.map((pack) => {
                    const installing = installingPackIds.has(pack.id);
                    const pct = packProgress[pack.id]?.percent ?? 0;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        disabled={installing}
                        onClick={() => onInstallPack(pack)}
                        className="bento-btn-ghost inline-flex h-8 items-center gap-2 px-3 text-[10.5px] font-semibold uppercase tracking-wider tabular-nums disabled:opacity-60 cursor-pointer"
                      >
                        {installing ? (
                          <Loader2 className="h-3 w-3 animate-spin text-white" />
                        ) : (
                          <Download className="h-3 w-3 text-zinc-400" />
                        )}
                        <span>{pack.name}</span>
                        <span className="text-zinc-500">
                          {installing ? `${pct}%` : pack.mcVersion}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Wide Launch / Inline Progress / Stop Button */}
        <div className="relative z-10 w-full">
          {selectedInstance ? (
            isDownloading ? (
              <div className="relative flex h-12 w-full items-center justify-between overflow-hidden rounded-[10px] border border-white/25 bg-black/50 px-4">
                <div
                  className="bento-progress-fill absolute inset-y-0 left-0"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
                <span className="relative z-10 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-white truncate">
                  {stageLabel}
                </span>
                <span className="relative z-10 text-[11px] font-semibold text-zinc-300 tabular-nums">
                  {progressPct}%
                </span>
              </div>
            ) : isRunning ? (
              <button
                id="kill-instance-btn"
                type="button"
                onClick={onKill}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-red-500/45 bg-red-500/20 text-[13px] font-bold uppercase tracking-[0.18em] text-red-200 hover:bg-red-500/30 transition-colors cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                STOP
              </button>
            ) : (
              <button
                id="play-instance-btn"
                type="button"
                disabled={isBusy}
                onClick={() => onLaunch(selectedInstance.id)}
                className="bento-btn-accent flex h-12 w-full items-center justify-center gap-2 text-[13.5px] font-extrabold uppercase tracking-[0.2em] disabled:opacity-45 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                LAUNCH
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onNewInstance}
              className="bento-btn-accent flex h-12 w-full items-center justify-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.16em] cursor-pointer"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              NEW PROFILE
            </button>
          )}
        </div>
      </BentoCard>

      {/* Account Tile (Col 9-12, Row 1) */}
      <BentoCard
        as="section"
        className="relative col-span-12 md:col-span-4 row-span-1 flex items-center justify-between gap-3 p-4"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative shrink-0">
            <PlayerAvatar username={activeAccount?.username ?? ''} size={40} />
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#101012] ${
                isOnline ? 'bg-[#34d399]' : 'border border-zinc-400 bg-[#101012]'
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold text-white leading-tight">
              {activeAccount ? activeAccount.username : 'NO ACCOUNT'}
            </div>
            <div className="mt-1">
              {activeAccount ? (
                <AccountBadge accountType={activeAccount.accountType} />
              ) : (
                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
                  OFFLINE
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="relative shrink-0" ref={accountMenuRef}>
          {activeAccount ? (
            <button
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              className="bento-btn-ghost h-8 px-3 text-[10px] font-semibold uppercase tracking-wider cursor-pointer"
            >
              SWITCH
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenMsLogin}
              className="bento-btn-accent h-8 px-3 text-[10px] font-bold uppercase tracking-wider cursor-pointer"
            >
              LOGIN
            </button>
          )}

          {accountMenuOpen && (
            <div className="bento-popover absolute right-0 top-full z-40 mt-2 w-[224px] p-2">
              <div className="max-h-[168px] overflow-y-auto space-y-0.5">
                {accounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      onSwitchAccount(acc.id);
                      setAccountMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors cursor-pointer ${
                      acc.isActive
                        ? 'bg-white/[0.1] text-white'
                        : 'text-zinc-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <PlayerAvatar username={acc.username} size={22} />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                      {acc.username}
                    </span>
                    {acc.isActive && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                  </button>
                ))}
              </div>
              <div className="mt-1.5 border-t border-white/[0.09] pt-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenMsLogin();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white hover:bg-white/[0.08] cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  MICROSOFT
                </button>
              </div>
            </div>
          )}
        </div>
      </BentoCard>

      {/* Quick Profiles / Signature Packs Fallback Tile (Col 9-12, Row 2) */}
      <BentoCard
        as="section"
        className="col-span-12 md:col-span-4 row-span-1 flex min-h-0 flex-col overflow-hidden p-4"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {instances.length === 0 ? 'SIGNATURE PACKS' : 'PROFILES'}
            </span>
            <span className="rounded-[6px] bg-white/[0.07] px-1.5 py-[1px] text-[9.5px] font-semibold text-zinc-400 tabular-nums">
              {instances.length === 0 ? packs.length : instances.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onNewInstance}
            className="bento-btn-ghost flex h-6 w-6 items-center justify-center cursor-pointer"
            aria-label="New profile"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-2.5 min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
          {instances.length === 0 ? (
            packs.map((pack) => {
              const installing = installingPackIds.has(pack.id);
              const pct = packProgress[pack.id]?.percent ?? 0;
              return (
                <button
                  key={pack.id}
                  type="button"
                  disabled={installing}
                  onClick={() => onInstallPack(pack)}
                  className="bento-inner flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-white/[0.07] hover:border-white/[0.2] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-semibold text-white">
                      {pack.name}
                    </div>
                    <div className="mt-0.5 text-[9.5px] font-medium uppercase tracking-wider text-zinc-400 tabular-nums">
                      {pack.mcVersion} · {pack.loader.toUpperCase()}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-[7px] border border-white/[0.14] bg-white/[0.06] px-2 py-1 text-[9.5px] font-semibold uppercase tracking-wider text-white tabular-nums">
                    {installing ? (
                      <>
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        {pct}%
                      </>
                    ) : (
                      'INSTALL'
                    )}
                  </span>
                </button>
              );
            })
          ) : (
            instances.map((inst) => {
              const active = selectedInstance?.id === inst.id;
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => onSelectInstance(inst.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                    active ? 'bento-inner-active' : 'bento-inner hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          active ? 'bg-white' : 'border border-zinc-500 bg-transparent'
                        }`}
                      />
                      <span className="truncate text-[12.5px] font-semibold text-zinc-100">
                        {inst.name}
                      </span>
                    </div>
                    <div className="mt-1 pl-3.5 text-[9.5px] font-medium uppercase tracking-wider text-zinc-400 tabular-nums">
                      {inst.mcVersion} · {inst.loader.toUpperCase()}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] font-medium text-zinc-400 tabular-nums">
                    {formatPlaytime(inst.totalPlaytimeSecs)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </BentoCard>

      {/* Bottom 3-Part Utility Row (Col 1-12, Row 3) */}
      <div className="col-span-12 grid grid-cols-12 gap-3">
        {/* Specs Tile */}
        <BentoCard as="section" className="col-span-12 md:col-span-4 flex flex-col justify-between gap-2 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            SPECS
          </div>
          <div className="grid grid-cols-4 gap-1.5 tabular-nums">
            <div className="bento-inner px-2 py-1.5 min-w-0">
              <div className="text-[8.5px] font-semibold uppercase tracking-wider text-zinc-500">
                LOADER
              </div>
              <div className="mt-0.5 truncate text-[11px] font-semibold uppercase text-zinc-100">
                {selectedInstance ? selectedInstance.loader : '—'}
              </div>
            </div>
            <div className="bento-inner px-2 py-1.5 min-w-0">
              <div className="text-[8.5px] font-semibold uppercase tracking-wider text-zinc-500">
                RAM
              </div>
              <div className="mt-0.5 truncate text-[11px] font-semibold text-zinc-100">
                {selectedInstance ? `${selectedInstance.ramMaxMb}` : '—'}
              </div>
            </div>
            <div className="bento-inner px-2 py-1.5 min-w-0">
              <div className="text-[8.5px] font-semibold uppercase tracking-wider text-zinc-500">
                MODS
              </div>
              <div className="mt-0.5 truncate text-[11px] font-semibold text-zinc-100">
                {selectedInstance ? selectedInstance.modCount : '—'}
              </div>
            </div>
            <div className="bento-inner px-2 py-1.5 min-w-0">
              <div className="text-[8.5px] font-semibold uppercase tracking-wider text-zinc-500">
                TIME
              </div>
              <div className="mt-0.5 truncate text-[11px] font-semibold text-white">
                {selectedInstance ? formatPlaytime(selectedInstance.totalPlaytimeSecs) : '—'}
              </div>
            </div>
          </div>
        </BentoCard>

        {/* Live 3-Line Console Ticker */}
        <BentoCard
          as="section"
          interactive
          onClick={() => onNavigate('console')}
          className="col-span-12 md:col-span-5 flex flex-col justify-between gap-1.5 p-3.5 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isRunning
                    ? 'bg-[#34d399] animate-pulse'
                    : isDownloading
                      ? 'bg-[#fbbf24] animate-pulse'
                      : 'border border-zinc-500 bg-transparent'
                }`}
              />
              CONSOLE
            </span>
            <span className="text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
              {launchState.state}
            </span>
          </div>
          <div className="bento-inner flex h-[48px] flex-col justify-center overflow-hidden px-2.5 py-1 space-y-0.5">
            {recentLogs.length === 0 ? (
              <div className="truncate text-[10.5px] text-zinc-500 tabular-nums">
                {launchState.message || 'IDLE — NO OUTPUT'}
              </div>
            ) : (
              recentLogs.map((entry, i) => (
                <div
                  key={`${entry.timestamp}-${i}`}
                  className="flex items-center gap-2 text-[10px] leading-tight tabular-nums"
                >
                  <span className="shrink-0 text-zinc-600">{entry.timestamp}</span>
                  <span
                    className={`truncate ${
                      entry.level === 'ERROR'
                        ? 'text-[#f87171]'
                        : entry.level === 'WARN'
                          ? 'text-[#fbbf24]'
                          : 'text-zinc-400'
                    }`}
                  >
                    {entry.line}
                  </span>
                </div>
              ))
            )}
          </div>
        </BentoCard>

        {/* Quick Actions Tile */}
        <BentoCard as="section" className="col-span-12 md:col-span-3 flex flex-col justify-between gap-2 p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            ACTIONS
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={!selectedInstance}
              onClick={() => selectedInstance && onOpenFolder(selectedInstance.id)}
              className="bento-btn-ghost flex h-[48px] flex-col items-center justify-center gap-1 px-1 text-[9px] font-semibold uppercase tracking-wider disabled:opacity-40 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-zinc-300" />
              FOLDER
            </button>
            <button
              type="button"
              onClick={() => onNavigate('console')}
              className="bento-btn-ghost flex h-[48px] flex-col items-center justify-center gap-1 px-1 text-[9px] font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Terminal className="h-3.5 w-3.5 text-zinc-300" />
              CONSOLE
            </button>
            <button
              type="button"
              onClick={() => onNavigate('mods')}
              className="bento-btn-ghost flex h-[48px] flex-col items-center justify-center gap-1 px-1 text-[9px] font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Package className="h-3.5 w-3.5 text-zinc-300" />
              MODS
            </button>
          </div>
        </BentoCard>
      </div>
    </div>
  );
}
