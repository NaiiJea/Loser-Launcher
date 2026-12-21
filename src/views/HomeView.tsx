import { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Check,
  Plus,
  AlertTriangle,
  Terminal,
  Square,
  Play,
  FolderOpen,
  Package,
  Boxes,
} from 'lucide-react';
import { formatPlaytime } from '../lib/tauri';
import { PackIcon } from '../components/PackIcon';
import { AccountBadge, PlayerAvatar } from '../components/Sidebar';
import { getVersionThumbnail } from '../lib/versionThumbnails';
import type {
  Account,
  DownloadProgressEvent,
  Instance,
  LaunchState,
  NavTab,
} from '../types/launcher';

interface HomeViewProps {
  instances: Instance[];
  selectedInstance: Instance | null;
  activeAccount: Account | null;
  onSelectInstance: (id: string) => void;
  onNewInstance: () => void;
  onLaunch: (id: string) => void;
  onKill: () => void;
  onOpenFolder: (id: string) => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  onNavigate: (tab: NavTab) => void;
}

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
}

export function HomeView({
  instances,
  selectedInstance,
  activeAccount,
  onSelectInstance,
  onNewInstance,
  onLaunch,
  onKill,
  onOpenFolder,
  launchState,
  downloadProgress,
  onNavigate,
}: HomeViewProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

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

  const isDownloading =
    launchState.state === 'Downloading' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isRunning =
    launchState.state === 'Running' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isCrashed =
    launchState.state === 'Crashed' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isBusy = launchState.state === 'Downloading' || launchState.state === 'Running';

  const progressPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  const playtimeSuffix =
    selectedInstance && (selectedInstance.totalPlaytimeSecs ?? 0) >= 60
      ? ` • ${formatPlaytime(selectedInstance.totalPlaytimeSecs)}`
      : '';

  const profileSub = selectedInstance
    ? `${selectedInstance.mcVersion} • ${selectedInstance.loader.toUpperCase()}${playtimeSuffix}`
    : 'NO PROFILE';

  const stageLabel = downloadProgress
    ? `${downloadProgress.stage.toUpperCase()} ${progressPct}%`
    : 'STARTING JVM...';

  const heroThumb = selectedInstance
    ? getVersionThumbnail(selectedInstance.mcVersion).src
    : getVersionThumbnail('1.21.4').src;

  return (
    <div className="flex h-full w-full gap-4 p-4 lg:p-5 overflow-hidden select-none">
      {/* Main Active Profile Hero */}
      <section className="glass-panel relative flex min-w-0 flex-1 flex-col justify-between overflow-hidden rounded-2xl p-5">
        <img
          src={heroThumb}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(6,6,7,0.72) 0%, rgba(6,6,7,0.58) 45%, rgba(6,6,7,0.94) 100%)',
          }}
        />

        {/* Top Bar Inside Hero */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <span className="glass-pill inline-flex h-7 items-center rounded-lg px-2.5 font-mono-code text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 max-w-[220px] truncate">
            {selectedInstance ? selectedInstance.name : 'NO PROFILE'}
          </span>

          {activeAccount && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="glass-pill inline-flex h-7 items-center gap-2 rounded-lg pl-1 pr-2.5 text-zinc-200 hover:border-white/[0.24] transition-colors cursor-pointer"
            >
              <PlayerAvatar username={activeAccount.username} size={20} />
              <span className="font-mono-code text-[10.5px] font-semibold max-w-[120px] truncate">
                {activeAccount.username}
              </span>
              <AccountBadge accountType={activeAccount.accountType} />
            </button>
          )}
        </div>

        {/* Center Active Profile Summary */}
        <div className="relative z-10 flex flex-col items-center justify-center text-center px-4">
          {selectedInstance ? (
            <>
              {selectedInstance.signaturePackId && (
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.14] bg-[#0B0B0E]/85 shadow-xl">
                  <PackIcon packId={selectedInstance.signaturePackId} size={36} />
                </div>
              )}
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)]">
                {selectedInstance.name}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 font-mono-code text-[11px] font-semibold uppercase tracking-[0.12em]">
                <span className="rounded-md border border-white/[0.12] bg-black/55 px-2.5 py-0.5 text-zinc-100">
                  {selectedInstance.mcVersion}
                </span>
                <span
                  className={`rounded-md px-2.5 py-0.5 ${
                    selectedInstance.loader !== 'Vanilla'
                      ? 'accent-tint-soft border border-[var(--ll-accent)]/30'
                      : 'border border-white/[0.1] bg-black/45 text-zinc-400'
                  }`}
                >
                  {selectedInstance.loader}
                </span>
                <span className="rounded-md border border-white/[0.1] bg-black/45 px-2.5 py-0.5 text-zinc-300">
                  {formatGb(selectedInstance.ramMaxMb)}
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold uppercase tracking-[0.16em] text-zinc-200">
                NO PROFILES
              </h1>
              <p className="font-mono-code text-[11px] uppercase tracking-wider text-zinc-400">
                Create a profile or install a Signature Pack to begin.
              </p>
            </div>
          )}
        </div>

        {/* Bottom-Center Launch Dock */}
        <div className="relative z-20 flex flex-col items-center gap-2 pb-0.5">
          {isCrashed && (
            <button
              type="button"
              onClick={() => onNavigate('console')}
              className="glass-pill inline-flex items-center gap-2 rounded-full border-[#EF4444]/40 px-3.5 py-1 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#FCA5A5] hover:bg-[#EF4444]/15 transition-colors cursor-pointer"
            >
              <AlertTriangle className="h-3 w-3 text-[#EF4444]" />
              CRASHED • VIEW LOG
              <Terminal className="h-3 w-3" />
            </button>
          )}

          <div className="relative w-[392px] max-w-full" ref={switcherRef}>
            {switcherOpen && (
              <div className="glass-popover absolute bottom-full left-0 right-0 z-40 mb-2.5 rounded-xl p-2">
                <div className="max-h-[210px] overflow-y-auto space-y-0.5">
                  {instances.map((inst) => {
                    const active = selectedInstance?.id === inst.id;
                    const pt =
                      (inst.totalPlaytimeSecs ?? 0) >= 60
                        ? ` • ${formatPlaytime(inst.totalPlaytimeSecs)}`
                        : '';
                    const thumb = getVersionThumbnail(inst.mcVersion);
                    return (
                      <button
                        key={inst.id}
                        type="button"
                        onClick={() => {
                          onSelectInstance(inst.id);
                          setSwitcherOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-white/[0.09] text-white'
                            : 'text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative h-[28px] w-[42px] shrink-0 overflow-hidden rounded border border-white/[0.12] bg-black">
                            <img
                              src={thumb.src}
                              alt={inst.mcVersion}
                              className="h-full w-full object-cover"
                            />
                            {inst.signaturePackId && (
                              <div className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-sm bg-black/80">
                                <PackIcon packId={inst.signaturePackId} size={13} />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-semibold leading-tight">
                              {inst.name}
                            </div>
                            <div className="mt-0.5 font-mono-code text-[9.5px] uppercase tracking-wider text-zinc-400">
                              {inst.mcVersion} • {inst.loader}
                              {pt}
                            </div>
                          </div>
                        </div>
                        {active && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ll-accent)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1 border-t border-white/[0.08] pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onNewInstance();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--ll-accent)] hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    NEW PROFILE
                  </button>
                </div>
              </div>
            )}

            <div className="glass-dock flex h-[60px] w-full items-stretch overflow-hidden rounded-xl">
              {selectedInstance ? (
                isDownloading ? (
                  <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#09090D]/90 px-4">
                    <div
                      className="absolute inset-y-0 left-0 ll-progress-fill"
                      style={{ width: `${Math.max(4, progressPct)}%` }}
                    />
                    <span className="relative z-10 font-mono-code text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ll-accent)] truncate max-w-full">
                      {stageLabel}
                    </span>
                    <span className="relative z-10 mt-0.5 font-mono-code text-[9.5px] uppercase tracking-[0.08em] text-zinc-400">
                      {profileSub}
                    </span>
                  </div>
                ) : isRunning ? (
                  <button
                    id="kill-instance-btn"
                    type="button"
                    onClick={onKill}
                    className="flex flex-1 flex-col items-center justify-center bg-[#EF4444] text-white hover:bg-red-600 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 font-display text-[15px] font-bold uppercase tracking-[0.18em] leading-none">
                      <Square className="h-3.5 w-3.5 fill-current" />
                      STOP
                    </span>
                    <span className="mt-1 font-mono-code text-[9.5px] uppercase tracking-[0.1em] text-white/80">
                      {profileSub}
                    </span>
                  </button>
                ) : (
                  <button
                    id="play-instance-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={() => onLaunch(selectedInstance.id)}
                    className="launch-btn-hero flex flex-1 flex-col items-center justify-center disabled:opacity-50 cursor-pointer"
                  >
                    <span className="font-display text-[15px] font-extrabold uppercase tracking-[0.2em] leading-none">
                      LAUNCH
                    </span>
                    <span className="mt-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.12em] opacity-80">
                      {profileSub}
                    </span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onNewInstance}
                  className="launch-btn-hero flex flex-1 flex-col items-center justify-center cursor-pointer"
                >
                  <span className="font-display text-[14px] font-extrabold uppercase tracking-[0.18em] leading-none">
                    NEW PROFILE
                  </span>
                </button>
              )}

              <button
                id="launch-profile-switcher-btn"
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="flex w-12 shrink-0 items-center justify-center border-l border-white/[0.12] bg-[#0B0B10]/88 text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                aria-label="Switch profile"
                aria-expanded={switcherOpen}
              >
                <ChevronUp
                  className={`h-4 w-4 transition-transform duration-150 ${
                    switcherOpen ? 'rotate-180 text-[var(--ll-accent)]' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Right Utility Panel: Profiles + Active Specs */}
      <aside className="glass-panel hidden md:flex w-[276px] xl:w-[296px] shrink-0 flex-col rounded-2xl overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3 shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-[11.5px] font-bold uppercase tracking-[0.16em] text-zinc-100">
                PROFILES
              </span>
              <span className="rounded bg-white/[0.07] px-1.5 py-[1px] font-mono-code text-[9.5px] text-zinc-400">
                {instances.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onNewInstance}
              className="flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:border-[var(--ll-accent)]/50 hover:text-[var(--ll-accent)] transition-colors cursor-pointer"
              title="New Profile"
              aria-label="New profile"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {instances.length === 0 ? (
              <div className="flex h-full items-center justify-center font-mono-code text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                NO PROFILES
              </div>
            ) : (
              instances.map((inst) => {
                const active = selectedInstance?.id === inst.id;
                const pt = formatPlaytime(inst.totalPlaytimeSecs);
                const thumb = getVersionThumbnail(inst.mcVersion);
                return (
                  <div
                    key={inst.id}
                    onClick={() => onSelectInstance(inst.id)}
                    className={`group relative flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer transition-colors ${
                      active ? 'll-card-active' : 'll-card hover:border-white/[0.16]'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[var(--ll-accent)]" />
                    )}
                    <div className="relative h-[36px] w-[44px] shrink-0 overflow-hidden rounded-lg border border-white/[0.12] bg-black ml-0.5">
                      <img
                        src={thumb.src}
                        alt={inst.mcVersion}
                        className="h-full w-full object-cover"
                      />
                      {inst.signaturePackId && (
                        <div className="absolute bottom-0.5 right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-sm border border-white/[0.16] bg-black/85">
                          <PackIcon packId={inst.signaturePackId} size={14} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-[12px] font-semibold text-zinc-100 leading-tight">
                        {inst.name}
                      </div>
                      <div className="mt-1 flex items-center gap-1 font-mono-code text-[9px] uppercase tracking-wider text-zinc-400">
                        <span>{inst.mcVersion}</span>
                        <span className="text-zinc-600">•</span>
                        <span className={inst.loader !== 'Vanilla' ? 'text-[var(--ll-accent)]' : ''}>
                          {inst.loader}
                        </span>
                        <span className="text-zinc-600">•</span>
                        <span>{pt}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onLaunch(inst.id);
                      }}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all cursor-pointer disabled:opacity-35 ${
                        active
                          ? 'accent-btn'
                          : 'border border-white/[0.08] bg-white/[0.04] text-zinc-400 opacity-75 group-hover:opacity-100 hover:border-[var(--ll-accent)]/50 hover:text-[var(--ll-accent)]'
                      }`}
                      title={`Launch ${inst.name}`}
                      aria-label={`Launch ${inst.name}`}
                    >
                      <Play className="h-3 w-3 fill-current ml-0.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {selectedInstance && (
          <div className="shrink-0 border-t border-white/[0.08] bg-black/28 p-3.5 space-y-2.5">
            <div className="font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              SPECS
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  RAM
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-zinc-100">
                  {formatGb(selectedInstance.ramMaxMb)}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  MODS
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-zinc-100">
                  {selectedInstance.modCount}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  TIME
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-[var(--ll-accent)]">
                  {formatPlaytime(selectedInstance.totalPlaytimeSecs)}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  LOADER
                </div>
                <div className="mt-0.5 truncate font-mono-code text-[11px] font-semibold uppercase text-zinc-100">
                  {selectedInstance.loader}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('mods')}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <Package className="h-3 w-3 text-zinc-400" />
                MODS
              </button>
              <button
                type="button"
                onClick={() => onNavigate('packs')}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <Boxes className="h-3 w-3 text-zinc-400" />
                PACKS
              </button>
              <button
                type="button"
                onClick={() => onOpenFolder(selectedInstance.id)}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <FolderOpen className="h-3 w-3 text-zinc-400" />
                FOLDER
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
