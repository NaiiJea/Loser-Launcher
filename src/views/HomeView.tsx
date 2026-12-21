import { useMemo } from 'react';
import {
  AlertTriangle,
  Download,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { getVersionBanner } from '../lib/versionBanners';
import { VersionBanner } from '../components/VersionBanner';
import type {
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
  packs: SignaturePack[];
  installingPackIds: Set<string>;
  packProgress: Record<string, SignatureProgressEvent>;
  onSelectInstance: (id: string) => void;
  onNewInstance: () => void;
  onEditInstance: (inst: Instance) => void;
  onInstallPack: (pack: SignaturePack) => void;
  onLaunch: (id: string) => void;
  onKill: () => void;
  onOpenFolder: (id: string) => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  onNavigate: (tab: NavTab) => void;
}

const MAX_CAROUSEL_CARDS = 4;

export function HomeView({
  instances,
  selectedInstance,
  packs,
  installingPackIds,
  packProgress,
  onSelectInstance,
  onNewInstance,
  onEditInstance,
  onInstallPack,
  onLaunch,
  onKill,
  onOpenFolder,
  launchState,
  downloadProgress,
  onNavigate,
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
    : packs[0]
      ? getVersionBanner(packs[0].mcVersion)
      : null;

  const carouselInstances = useMemo(() => {
    if (instances.length <= MAX_CAROUSEL_CARDS) return instances;
    const selectedIdx = selectedInstance
      ? instances.findIndex((i) => i.id === selectedInstance.id)
      : 0;
    if (selectedIdx < MAX_CAROUSEL_CARDS) {
      return instances.slice(0, MAX_CAROUSEL_CARDS);
    }
    const start = Math.min(
      Math.max(0, selectedIdx - (MAX_CAROUSEL_CARDS - 1)),
      instances.length - MAX_CAROUSEL_CARDS
    );
    return instances.slice(start, start + MAX_CAROUSEL_CARDS);
  }, [instances, selectedInstance]);

  const watermarkText = selectedInstance ? selectedInstance.mcVersion : '00';

  return (
    <section className="relative flex h-full w-full flex-col justify-between overflow-hidden select-none bg-[#050505]">
      {/* Full-bleed atmospheric banner bleeding behind the floating top nav */}
      {heroBanner ? (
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

      {/* Smooth dark gradient scrims for nav, hero, and bottom carousel legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(5,5,5,0.72) 0%, rgba(5,5,5,0.28) 20%, rgba(5,5,5,0.06) 40%, rgba(5,5,5,0.08) 58%, rgba(5,5,5,0.72) 82%, rgba(5,5,5,0.96) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(5,5,5,0.88) 0%, rgba(5,5,5,0.6) 34%, rgba(5,5,5,0.2) 64%, rgba(5,5,5,0.05) 100%)',
        }}
      />

      {/* Left-middle Hero */}
      <div className="relative z-10 flex flex-1 flex-col justify-center px-10 md:px-14 pt-16 pb-4">
        <div className="max-w-xl">
          {selectedInstance ? (
            <>
              {(isCrashed || isRunning || isDownloading) && (
                <div className="mb-4">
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
                  ) : (
                    <div className="inline-flex h-7 items-center gap-2 rounded-full border border-white/[0.16] bg-black/55 backdrop-blur-md px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-100 tabular-nums">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#fbbf24] animate-pulse" />
                      {stageLabel}
                    </div>
                  )}
                </div>
              )}

              <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-[1.03] drop-shadow-[0_4px_24px_rgba(0,0,0,0.65)]">
                {selectedInstance.name}
              </h1>

              <p className="mt-3 text-[14px] font-medium tracking-[0.02em] text-zinc-300/90 tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
                {selectedInstance.mcVersion} · {selectedInstance.loader} · {selectedInstance.ramMaxMb} MB
              </p>

              <div className="mt-7 flex items-center gap-2.5">
                {isDownloading ? (
                  <div className="relative flex h-11 min-w-[200px] items-center justify-between gap-4 overflow-hidden rounded-[12px] border border-white/30 bg-black/55 backdrop-blur-md px-5">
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
                    className="inline-flex h-11 items-center justify-center gap-2.5 rounded-[12px] border border-red-500/50 bg-red-500/20 backdrop-blur-md px-7 text-[13.5px] font-bold tracking-[0.06em] text-red-100 hover:bg-red-500/35 transition-colors cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop
                  </button>
                ) : (
                  <button
                    id="play-instance-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={() => onLaunch(selectedInstance.id)}
                    className="bento-btn-accent inline-flex h-11 items-center justify-center gap-2.5 rounded-[12px] px-8 text-[13.5px] font-bold tracking-[0.04em] disabled:opacity-45 cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Launch
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenFolder(selectedInstance.id)}
                  className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md text-zinc-200 hover:bg-white/[0.16] hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                  aria-label="Open profile folder"
                  title="Open folder"
                >
                  <FolderOpen className="h-4 w-4" strokeWidth={1.8} />
                </button>

                <button
                  type="button"
                  onClick={() => onEditInstance(selectedInstance)}
                  className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-white/[0.16] bg-white/[0.08] backdrop-blur-md text-zinc-200 hover:bg-white/[0.16] hover:border-white/30 hover:text-white transition-colors cursor-pointer"
                  aria-label="Profile settings"
                  title="Profile settings"
                >
                  <SlidersHorizontal className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-[1.03]">
                No Profile
              </h1>
              <p className="mt-3 text-[14px] font-medium text-zinc-300/85">
                Create a new profile or install a signature pack to get started.
              </p>
              <div className="mt-7 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onNewInstance}
                  className="bento-btn-accent inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-7 text-[13.5px] font-bold tracking-[0.04em] cursor-pointer"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.4} />
                  New Profile
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Profile Artwork Carousel + Grid Button */}
      <div className="relative z-10 flex items-end gap-3 px-10 md:px-14 pb-8 pt-2">
        <div className="flex min-w-0 items-center gap-3 overflow-x-auto pb-0.5">
          {instances.length > 0
            ? carouselInstances.map((inst) => {
                const active = selectedInstance?.id === inst.id;
                const banner = getVersionBanner(inst.mcVersion);
                return (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => onSelectInstance(inst.id)}
                    className={`group relative h-[94px] w-[184px] sm:w-[206px] shrink-0 overflow-hidden rounded-[14px] text-left transition-all duration-150 cursor-pointer ${
                      active
                        ? 'border border-white/95 opacity-100 shadow-[0_10px_30px_rgba(0,0,0,0.65)]'
                        : 'border border-white/[0.14] opacity-72 hover:opacity-100 hover:border-white/45'
                    }`}
                    aria-pressed={active}
                    aria-label={`Select profile ${inst.name}`}
                  >
                    <VersionBanner
                      src={banner.src}
                      fallbackSrc={banner.fallbackSrc}
                      scrim="none"
                      className="absolute inset-0"
                      imgClassName="transition-transform duration-300 group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(5,5,5,0.06) 0%, rgba(5,5,5,0.42) 55%, rgba(5,5,5,0.92) 100%)',
                      }}
                    />
                    <div className="relative z-10 flex h-full flex-col justify-end p-3">
                      <div className="truncate text-[13px] font-bold text-white leading-tight drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
                        {inst.name}
                      </div>
                      <div className="mt-0.5 truncate text-[10.5px] font-medium text-zinc-300/90 tabular-nums">
                        {inst.mcVersion} · {inst.loader}
                      </div>
                    </div>
                  </button>
                );
              })
            : packs.slice(0, MAX_CAROUSEL_CARDS).map((pack) => {
                const installing = installingPackIds.has(pack.id);
                const pct = packProgress[pack.id]?.percent ?? 0;
                const banner = getVersionBanner(pack.mcVersion);
                return (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={installing}
                    onClick={() => onInstallPack(pack)}
                    className="group relative h-[94px] w-[184px] sm:w-[206px] shrink-0 overflow-hidden rounded-[14px] border border-white/[0.14] text-left opacity-85 hover:opacity-100 hover:border-white/45 transition-all duration-150 disabled:opacity-65 cursor-pointer"
                  >
                    <VersionBanner
                      src={banner.src}
                      fallbackSrc={banner.fallbackSrc}
                      scrim="none"
                      className="absolute inset-0"
                      imgClassName="transition-transform duration-300 group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(5,5,5,0.08) 0%, rgba(5,5,5,0.48) 55%, rgba(5,5,5,0.92) 100%)',
                      }}
                    />
                    <div className="relative z-10 flex h-full flex-col justify-between p-3">
                      <div className="flex justify-end">
                        <span className="inline-flex h-5 items-center gap-1 rounded-full border border-white/20 bg-black/55 backdrop-blur-sm px-2 text-[9.5px] font-semibold uppercase tracking-wider text-white tabular-nums">
                          {installing ? (
                            <>
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              {pct}%
                            </>
                          ) : (
                            <>
                              <Download className="h-2.5 w-2.5" />
                              Install
                            </>
                          )}
                        </span>
                      </div>
                      <div>
                        <div className="truncate text-[13px] font-bold text-white leading-tight">
                          {pack.name}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] font-medium text-zinc-300/90 tabular-nums">
                          {pack.mcVersion} · {pack.loader}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
        </div>

        {/* Compact Grid Button opening Profiles */}
        <button
          id="open-profiles-grid-btn"
          type="button"
          onClick={() => onNavigate('instances')}
          className="flex h-[94px] w-[62px] shrink-0 items-center justify-center rounded-[14px] border border-white/[0.14] bg-white/[0.06] backdrop-blur-md text-zinc-300 hover:bg-white/[0.14] hover:border-white/40 hover:text-white transition-all cursor-pointer"
          aria-label="Open all profiles"
          title="All profiles"
        >
          <LayoutGrid className="h-5 w-5" strokeWidth={1.8} />
        </button>
      </div>
    </section>
  );
}
