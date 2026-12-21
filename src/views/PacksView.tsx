import { useState } from 'react';
import { Play, Download, Loader2, AlertCircle, X } from 'lucide-react';
import { getVersionBanner } from '../lib/versionBanners';
import { BentoCard } from '../components/BentoCard';
import { VersionBanner } from '../components/VersionBanner';
import type {
  Instance,
  LaunchState,
  SignaturePack,
  SignatureProgressEvent,
} from '../types/launcher';

interface PacksViewProps {
  packs: SignaturePack[];
  instances: Instance[];
  launchState: LaunchState;
  packProgress: Record<string, SignatureProgressEvent>;
  installingIds: Set<string>;
  packErrors: Record<string, string>;
  onDismissError: (packId: string) => void;
  onInstallPack: (pack: SignaturePack, includeOptional: boolean) => void;
  onPlayPack: (instanceId: string) => void;
}

export function PacksView({
  packs,
  instances,
  launchState,
  packProgress,
  installingIds,
  packErrors,
  onDismissError,
  onInstallPack,
  onPlayPack,
}: PacksViewProps) {
  const [includeOptional, setIncludeOptional] = useState(true);

  const isLaunchBusy =
    launchState.state === 'Downloading' || launchState.state === 'Running';

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden">
      {/* Compact Header Bento Tile */}
      <BentoCard className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-white">
            PACKS
          </h1>
          <span className="rounded-[6px] bg-white/[0.07] px-2 py-0.5 text-[10px] font-semibold text-zinc-400 tabular-nums">
            {packs.length}
          </span>
        </div>

        <button
          id="toggle-optional-mods-btn"
          type="button"
          onClick={() => setIncludeOptional((v) => !v)}
          className="inline-flex items-center gap-2.5 cursor-pointer select-none"
          role="switch"
          aria-checked={includeOptional}
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300">
            OPTIONAL MODS
          </span>
          <span
            className={`relative h-5 w-9 rounded-full border transition-colors ${
              includeOptional
                ? 'border-white/40 bg-white/15'
                : 'border-white/[0.12] bg-black/50'
            }`}
          >
            <span
              className={`absolute top-1/2 -translate-y-1/2 h-3.5 w-3.5 rounded-full transition-all ${
                includeOptional
                  ? 'left-[18px] bg-white'
                  : 'left-[2px] bg-zinc-500'
              }`}
            />
          </span>
        </button>
      </BentoCard>

      {/* Full-Height 2x2 Bento Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2 md:grid-rows-2 gap-3 overflow-y-auto md:overflow-hidden">
        {packs.map((pack) => {
          const installedInst = instances.find((i) => i.signaturePackId === pack.id) ?? null;
          const isInstalling = installingIds.has(pack.id);
          const progress = packProgress[pack.id];
          const pct = progress && !progress.done ? progress.percent : 0;
          const activeModCount = pack.mods.filter((m) => m.required || includeOptional).length;
          const banner = getVersionBanner(pack.mcVersion);

          return (
            <BentoCard
              key={pack.id}
              id={`pack-card-${pack.id}`}
              active={Boolean(installedInst)}
              interactive={!installedInst}
              className="relative flex min-h-0 flex-col justify-between overflow-hidden"
            >
              {/* Top Full-Bleed Version Banner Header */}
              <div className="relative h-[112px] shrink-0 w-full overflow-hidden">
                {/* Fallback Watermark behind banner */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -right-1 -top-2 text-[92px] font-extrabold leading-none tracking-tighter text-white/[0.04] tabular-nums"
                >
                  {pack.mcVersion}
                </span>

                <VersionBanner
                  src={banner.src}
                  fallbackSrc={banner.fallbackSrc}
                  scrim="header"
                  className="pointer-events-none absolute inset-0"
                />

                {/* Top-Right Frosted Category Tag */}
                <span className="absolute right-3.5 top-3 z-10 rounded-[8px] border border-white/[0.16] bg-[#08080a]/70 backdrop-blur-md px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-zinc-100">
                  {pack.tag}
                </span>

                {/* Bottom-Left Title + Metadata */}
                <div className="absolute inset-x-4 bottom-2.5 z-10 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        installedInst
                          ? 'bg-[#34d399]'
                          : 'border border-white/60 bg-black/40'
                      }`}
                    />
                    <h2 className="truncate text-[17.5px] font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                      {pack.name}
                    </h2>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider tabular-nums">
                    <span className="rounded-[7px] border border-white/[0.2] bg-[#08080a]/70 backdrop-blur-md px-2 py-0.5 text-white">
                      {pack.mcVersion}
                    </span>
                    <span className="rounded-[7px] border border-white/[0.12] bg-[#08080a]/65 backdrop-blur-md px-2 py-0.5 text-zinc-200">
                      {pack.loader.toUpperCase()}
                    </span>
                    <span className="rounded-[7px] border border-white/[0.12] bg-[#08080a]/65 backdrop-blur-md px-2 py-0.5 text-zinc-300">
                      {pack.recommendedRamMb} MB
                    </span>
                    <span className="rounded-[7px] border border-white/[0.12] bg-[#08080a]/65 backdrop-blur-md px-2 py-0.5 text-zinc-300">
                      {activeModCount}/{pack.mods.length} MODS
                    </span>
                  </div>
                </div>
              </div>

              {/* Card Body: Mod Chips, Error, Action Button */}
              <div className="flex min-h-0 flex-1 flex-col justify-between p-4 pt-3">
                <div className="min-h-0 flex-1 overflow-y-auto pr-0.5 mb-3">
                  <div className="flex flex-wrap gap-1.5">
                    {pack.mods.map((mod) => {
                      const muted = !mod.required && !includeOptional;
                      return (
                        <span
                          key={mod.slug}
                          className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-0.5 text-[10.5px] font-medium ${
                            muted
                              ? 'border-white/[0.05] bg-white/[0.015] text-zinc-600 line-through'
                              : mod.required
                                ? 'border-white/[0.14] bg-white/[0.06] text-zinc-100'
                                : 'border-white/[0.08] bg-white/[0.03] text-zinc-400'
                          }`}
                        >
                          {mod.slug}
                          {!mod.required && !muted && (
                            <span className="text-[8.5px] font-semibold uppercase tracking-wider text-zinc-500">
                              OPT
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Error Display */}
                {packErrors[pack.id] && (
                  <div className="mb-2.5 flex items-start gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f87171]" />
                    <span className="min-w-0 flex-1 break-words leading-snug">
                      {packErrors[pack.id]}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissError(pack.id)}
                      className="shrink-0 text-red-300/70 hover:text-red-100 cursor-pointer"
                      aria-label="Dismiss error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Bottom Action Button */}
                <div className="shrink-0">
                  {isInstalling ? (
                    <div className="relative flex h-10 w-full items-center justify-center overflow-hidden rounded-[10px] border border-white/25 bg-black/50 px-3">
                      <div
                        className="bento-progress-fill absolute inset-y-0 left-0"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                      <span className="relative z-10 inline-flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white truncate tabular-nums">
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
                        {progress?.step || `INSTALLING ${pct}%`}
                      </span>
                    </div>
                  ) : installedInst ? (
                    <button
                      id={`pack-play-${pack.id}`}
                      type="button"
                      disabled={isLaunchBusy}
                      onClick={() => onPlayPack(installedInst.id)}
                      className="bento-btn-accent flex h-10 w-full items-center justify-center gap-2 px-4 text-[12px] font-bold uppercase tracking-[0.14em] disabled:opacity-45 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      PLAY
                    </button>
                  ) : (
                    <button
                      id={`pack-install-${pack.id}`}
                      type="button"
                      onClick={() => onInstallPack(pack, includeOptional)}
                      className="bento-btn-accent flex h-10 w-full items-center justify-center gap-2 px-4 text-[12px] font-bold uppercase tracking-[0.14em] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      INSTALL
                    </button>
                  )}
                </div>
              </div>
            </BentoCard>
          );
        })}
      </div>
    </div>
  );
}
