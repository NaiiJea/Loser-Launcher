import { useMemo } from 'react';
import {
  AlertTriangle,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  Server,
  SlidersHorizontal,
  Square,
  Terminal,
} from 'lucide-react';
import tqqBg from '../assets/tqq-bg.jpg';
import { getVersionBanner } from '../lib/versionBanners';
import { VersionBanner } from '../components/VersionBanner';
import type { JavaMismatchHint } from '../lib/javaVersions';
import type {
  DownloadProgressEvent,
  Instance,
  LaunchState,
  NavTab,
} from '../types/launcher';

interface HomeViewProps {
  instances: Instance[];
  selectedInstance: Instance | null;
  onSelectInstance: (id: string) => void;
  onNewInstance: () => void;
  onQuickPlayDefault?: () => void;
  quickStarting?: boolean;
  onEditInstance: (inst: Instance) => void;
  onLaunch: (id: string) => void;
  onKill: () => void;
  onOpenFolder: (id: string) => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  onNavigate: (tab: NavTab) => void;
  tqqEnabled?: boolean;
  javaMismatchHint?: JavaMismatchHint | null;
}

function formatLastPlayed(iso: string | null): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Played just now';
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 60) return `Played ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Played ${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `Played ${diffDay}d ago`;
  return `Played ${new Date(ts).toLocaleDateString()}`;
}

export function HomeView({
  instances,
  selectedInstance,
  onSelectInstance,
  onNewInstance,
  onQuickPlayDefault,
  quickStarting = false,
  onEditInstance,
  onLaunch,
  onKill,
  onOpenFolder,
  launchState,
  downloadProgress,
  onNavigate,
  tqqEnabled = false,
  javaMismatchHint = null,
}: HomeViewProps) {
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

  const heroBanner = selectedInstance
    ? getVersionBanner(selectedInstance.mcVersion)
    : null;

  const otherInstances = useMemo(() => {
    return instances
      .filter((inst) => inst.id !== selectedInstance?.id)
      .sort((a, b) => {
        const tsA = a.lastPlayed ? Date.parse(a.lastPlayed) : 0;
        const tsB = b.lastPlayed ? Date.parse(b.lastPlayed) : 0;
        const safeA = Number.isNaN(tsA) ? 0 : tsA;
        const safeB = Number.isNaN(tsB) ? 0 : tsB;
        return safeB - safeA;
      });
  }, [instances, selectedInstance?.id]);

  const watermarkText = selectedInstance ? selectedInstance.mcVersion : '00';
  const lastPlayedLabel = selectedInstance
    ? formatLastPlayed(selectedInstance.lastPlayed)
    : null;

  return (
    <section className="relative flex h-full w-full flex-col justify-between overflow-hidden select-none bg-[#050505]">
      {/* Full-bleed atmospheric background (or subtle TQQ backdrop when easter egg is active) */}
      {tqqEnabled ? (
        <>
          <img
            src={tqqBg}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover blur-[3px] scale-[1.03] opacity-55 transition-opacity duration-500"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#050505]/60"
          />
        </>
      ) : heroBanner ? (
        <VersionBanner
          src={heroBanner.src}
          fallbackSrc={heroBanner.fallbackSrc}
          scrim="none"
          className="pointer-events-none absolute inset-0"
          imgClassName="scale-[1.01] transition-opacity duration-500"
        />
      ) : (
        <span
          aria-hidden="true"
          className="pointer-events-none select-none absolute right-6 top-16 text-[180px] lg:text-[240px] font-extrabold leading-none tracking-tighter text-white/[0.03] tabular-nums"
        >
          {watermarkText}
        </span>
      )}

      {/* Smooth dark gradient scrims for nav, hero, and bottom list legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(5,5,5,0.74) 0%, rgba(5,5,5,0.28) 22%, rgba(5,5,5,0.12) 45%, rgba(5,5,5,0.22) 64%, rgba(5,5,5,0.78) 84%, rgba(5,5,5,0.96) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(5,5,5,0.86) 0%, rgba(5,5,5,0.56) 38%, rgba(5,5,5,0.18) 68%, rgba(5,5,5,0.06) 100%)',
        }}
      />

      {/* Centered Main-Menu Hero */}
      <div className="relative z-10 flex flex-1 flex-col justify-center px-10 md:px-14 pt-16 pb-6">
        <div className="max-w-2xl">
          {selectedInstance ? (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {isCrashed ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('console')}
                    className="inline-flex h-7 items-center gap-2 rounded-full border border-red-500/45 bg-black/60 backdrop-blur-md px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="h-3 w-3 text-[#f87171]" />
                    Crashed · View Console
                  </button>
                ) : isRunning ? (
                  <div className="inline-flex h-7 items-center gap-2 rounded-full border border-white/[0.16] bg-black/55 backdrop-blur-md px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-100">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#34d399] animate-pulse" />
                    Running
                  </div>
                ) : isDownloading ? (
                  <div className="inline-flex h-7 items-center gap-2 rounded-full border border-white/[0.16] bg-black/55 backdrop-blur-md px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-100 tabular-nums">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#fbbf24] animate-pulse" />
                    {stageLabel}
                  </div>
                ) : (
                  <span className="inline-flex h-7 items-center rounded-full border border-white/[0.14] bg-black/45 backdrop-blur-md px-3 text-[11px] font-semibold tracking-[0.04em] text-zinc-100 tabular-nums">
                    {selectedInstance.mcVersion} · {selectedInstance.loader}
                  </span>
                )}

                {selectedInstance.quickConnectServer && (
                  <span
                    className="inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-full border border-white/[0.14] bg-black/45 backdrop-blur-md px-3 text-[11px] font-medium text-zinc-200"
                    title={`Quick-connect to ${selectedInstance.quickConnectServer}`}
                  >
                    <Server className="h-3 w-3 shrink-0 text-zinc-300" />
                    <span className="truncate">{selectedInstance.quickConnectServer}</span>
                  </span>
                )}
              </div>

              <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-[1.03] drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]">
                {selectedInstance.name}
              </h1>

              <p className="mt-3 text-[13.5px] font-medium tracking-[0.02em] text-zinc-300/85 tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
                {selectedInstance.ramMaxMb} MB
                {lastPlayedLabel ? ` · ${lastPlayedLabel}` : ''}
              </p>

              {javaMismatchHint && !isDownloading && !isRunning && (
                <button
                  type="button"
                  onClick={() =>
                    javaMismatchHint.source === 'instance'
                      ? onEditInstance(selectedInstance)
                      : onNavigate('settings')
                  }
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-[9px] border border-amber-500/35 bg-amber-500/15 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer tabular-nums"
                >
                  <AlertTriangle className="h-3 w-3 shrink-0 text-[#fbbf24]" />
                  <span>
                    Java {javaMismatchHint.selectedMajor} selected (
                    {javaMismatchHint.source === 'global' ? 'global' : 'profile'} override) · MC{' '}
                    {selectedInstance.mcVersion} expects Java {javaMismatchHint.expectedMajor}
                  </span>
                </button>
              )}

              {/* Prominent Play CTA + compact secondary actions */}
              <div className="mt-7 flex flex-wrap items-center gap-2.5">
                {isDownloading ? (
                  <div className="relative flex h-12 min-w-[210px] items-center justify-between gap-4 overflow-hidden rounded-[12px] border border-white/30 bg-black/55 backdrop-blur-md px-5">
                    <div
                      className="bento-progress-fill absolute inset-y-0 left-0"
                      style={{ width: `${Math.max(4, progressPct)}%` }}
                    />
                    <span className="relative z-10 text-[12px] font-semibold uppercase tracking-[0.1em] text-white truncate">
                      {stageLabel}
                    </span>
                    <span className="relative z-10 text-[12px] font-semibold text-zinc-200 tabular-nums">
                      {progressPct}%
                    </span>
                  </div>
                ) : isRunning ? (
                  <button
                    id="kill-instance-btn"
                    type="button"
                    onClick={onKill}
                    className="inline-flex h-12 items-center justify-center gap-2.5 rounded-[12px] border border-red-500/50 bg-red-500/20 backdrop-blur-md px-8 text-[14px] font-bold tracking-[0.06em] text-red-100 hover:bg-red-500/35 transition-colors cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    id="play-instance-btn"
                    type="button"
                    disabled={isBusy || quickStarting}
                    onClick={() => onLaunch(selectedInstance.id)}
                    title={
                      selectedInstance.quickConnectServer
                        ? `Play & connect to ${selectedInstance.quickConnectServer}`
                        : `Play ${selectedInstance.name}`
                    }
                    className="bento-btn-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-[12px] px-9 text-[14px] font-bold tracking-[0.04em] disabled:opacity-45 cursor-pointer"
                  >
                    {quickStarting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                    {quickStarting ? 'Preparing…' : 'Play'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenFolder(selectedInstance.id)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.16] hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                  aria-label="Open folder"
                  title="Open Folder"
                >
                  <FolderOpen className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="hidden sm:inline">Folder</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('console')}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.16] hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                  aria-label="Open console"
                  title="Open Console"
                >
                  <Terminal className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="hidden sm:inline">Console</span>
                </button>

                <button
                  type="button"
                  onClick={() => onEditInstance(selectedInstance)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.16] hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                  aria-label="Instance settings"
                  title="Instance Settings"
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="hidden sm:inline">Settings</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-[1.03]">
                No Profile
              </h1>
              <p className="mt-3 text-[14px] font-medium text-zinc-300/85">
                Starts a ready-to-play Fabric 1.21.4 profile with performance mods.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-2.5">
                {onQuickPlayDefault && (
                  <button
                    id="play-instance-btn"
                    type="button"
                    disabled={quickStarting}
                    onClick={onQuickPlayDefault}
                    className="bento-btn-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-[12px] px-8 text-[14px] font-bold tracking-[0.04em] disabled:opacity-55 cursor-pointer"
                  >
                    {quickStarting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                    {quickStarting ? 'Preparing…' : 'Play 1.21.4'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNewInstance}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md px-5 text-[13px] font-semibold text-zinc-100 hover:bg-white/[0.16] hover:border-white/30 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.2} />
                  New Profile
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Remaining instances cleanly listed below */}
      <div className="relative z-10 flex items-center justify-between gap-3 px-10 md:px-14 pb-8 pt-2">
        {otherInstances.length > 0 ? (
          <>
            <div className="flex min-w-0 items-center gap-2.5 overflow-x-auto pb-0.5">
              {otherInstances.map((inst) => (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => onSelectInstance(inst.id)}
                  className="group flex h-[62px] w-[196px] shrink-0 flex-col justify-center rounded-[12px] border border-white/[0.12] bg-black/45 backdrop-blur-md px-3.5 text-left transition-all duration-150 hover:border-white/35 hover:bg-black/60 cursor-pointer"
                  aria-label={`Select profile ${inst.name}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold text-zinc-100 group-hover:text-white leading-tight">
                      {inst.name}
                    </span>
                    {inst.quickConnectServer && (
                      <Server
                        className="h-3 w-3 shrink-0 text-zinc-400"
                        aria-label={`Quick-connect: ${inst.quickConnectServer}`}
                      />
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-400 tabular-nums">
                    {inst.mcVersion} · {inst.loader}
                  </div>
                </button>
              ))}
            </div>

            <button
              id="open-profiles-grid-btn"
              type="button"
              onClick={() => onNavigate('instances')}
              className="flex h-[62px] shrink-0 items-center justify-center gap-2 rounded-[12px] border border-white/[0.12] bg-white/[0.06] backdrop-blur-md px-4 text-[12px] font-medium text-zinc-300 hover:bg-white/[0.14] hover:border-white/35 hover:text-white transition-all cursor-pointer"
              aria-label="Open all profiles"
              title="All profiles"
            >
              <LayoutGrid className="h-4 w-4" strokeWidth={1.8} />
              <span className="hidden sm:inline">All</span>
            </button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <button
              id="open-profiles-grid-btn"
              type="button"
              onClick={() => onNavigate('instances')}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/[0.12] bg-white/[0.05] backdrop-blur-md px-3.5 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer"
            >
              <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.8} />
              All Profiles
            </button>
            <button
              type="button"
              onClick={onNewInstance}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/[0.12] bg-white/[0.05] backdrop-blur-md px-3.5 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              New Profile
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
