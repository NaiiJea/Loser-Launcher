import { useMemo, useState } from 'react';
import { AlertCircle, Download, Loader2, Play, X } from 'lucide-react';
import { getVersionBanner } from '../lib/versionBanners';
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

const FALLBACK_BANNER_POOL = [
  '/banners/1.21.jpg',
  '/banners/1.20.jpg',
  '/banners/1.19.jpg',
  '/banners/1.8.jpg',
  '/banners/26.jpg',
];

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

  // Ensure every pack card uses a distinct artwork banner when unused banners exist in /banners/
  const packBanners = useMemo(() => {
    const used = new Set<string>();
    const map: Record<string, { src: string; fallbackSrc: string }> = {};
    for (const pack of packs) {
      const base = getVersionBanner(pack.mcVersion);
      let chosen = base.src;
      if (used.has(chosen)) {
        const unused = FALLBACK_BANNER_POOL.find((candidate) => !used.has(candidate));
        if (unused) chosen = unused;
      }
      used.add(chosen);
      map[pack.id] = { src: chosen, fallbackSrc: base.fallbackSrc };
    }
    return map;
  }, [packs]);

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden select-none">
      {/* Minimal Header Row */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[18px] font-bold tracking-tight text-white">Signature Packs</h1>
          <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-medium text-zinc-400 tabular-nums">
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
          <span className="text-[12px] font-medium text-zinc-400">Optional mods</span>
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
      </div>

      {/* Borderless 2x2 Atmospheric Artwork Cards */}
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2 md:grid-rows-2 gap-3.5 overflow-y-auto md:overflow-hidden">
        {packs.map((pack) => {
          const installedInst = instances.find((i) => i.signaturePackId === pack.id) ?? null;
          const isInstalling = installingIds.has(pack.id);
          const progress = packProgress[pack.id];
          const pct = progress && !progress.done ? progress.percent : 0;
          const activeModCount = pack.mods.filter((m) => m.required || includeOptional).length;
          const banner = packBanners[pack.id] ?? getVersionBanner(pack.mcVersion);

          return (
            <article
              key={pack.id}
              id={`pack-card-${pack.id}`}
              className={`group relative flex min-h-[220px] md:min-h-0 flex-col justify-between overflow-hidden rounded-[18px] bg-[#08080a] p-5 transition-all duration-200 ${
                installedInst
                  ? 'ring-1 ring-white/25 shadow-[0_14px_40px_rgba(0,0,0,0.65)]'
                  : 'shadow-[0_12px_36px_rgba(0,0,0,0.55)] hover:shadow-[0_16px_44px_rgba(0,0,0,0.75)]'
              }`}
            >
              {/* Full-bleed background artwork */}
              <VersionBanner
                src={banner.src}
                fallbackSrc={banner.fallbackSrc}
                scrim="none"
                className="pointer-events-none absolute inset-0"
                imgClassName="transition-transform duration-500 group-hover:scale-105"
              />

              {/* Smooth bottom & edge gradient scrim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(5,5,5,0.16) 0%, rgba(5,5,5,0.22) 34%, rgba(5,5,5,0.78) 68%, rgba(5,5,5,0.95) 100%)',
                }}
              />

              {/* Top Tag + Mod Count */}
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/40 backdrop-blur-md px-2.5 py-0.5 text-[10px] font-medium tracking-[0.04em] text-zinc-200">
                  {installedInst && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                  )}
                  {pack.tag}
                </span>

                <span className="rounded-full bg-black/35 backdrop-blur-md px-2 py-0.5 text-[10px] font-medium text-zinc-300/90 tabular-nums">
                  {activeModCount}/{pack.mods.length} mods
                </span>
              </div>

              {/* Bottom Info, Subdued Mod Tags & Sleek Install CTA */}
              <div className="relative z-10 flex flex-col gap-2.5">
                <div>
                  <h2 className="truncate text-[21px] font-extrabold tracking-tight text-white leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
                    {pack.name}
                  </h2>
                  <p className="mt-0.5 text-[11.5px] font-medium text-zinc-300/85 tabular-nums">
                    {pack.mcVersion} · {pack.loader} · {pack.recommendedRamMb} MB
                  </p>
                </div>

                {/* Subdued Translucent Mod Tags */}
                <div className="flex max-h-[44px] flex-wrap gap-1 overflow-hidden">
                  {pack.mods.map((mod) => {
                    const muted = !mod.required && !includeOptional;
                    return (
                      <span
                        key={mod.slug}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-[1px] text-[10px] font-medium backdrop-blur-sm ${
                          muted
                            ? 'bg-white/[0.03] text-zinc-500/70 line-through'
                            : mod.required
                              ? 'bg-white/[0.08] text-zinc-200/90'
                              : 'bg-white/[0.04] text-zinc-400'
                        }`}
                      >
                        {mod.slug}
                      </span>
                    );
                  })}
                </div>

                {/* Error Display */}
                {packErrors[pack.id] && (
                  <div className="flex items-start gap-2 rounded-[10px] border border-red-500/40 bg-red-500/15 backdrop-blur-md px-3 py-2 text-[11px] text-red-100">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f87171]" />
                    <span className="min-w-0 flex-1 break-words leading-snug">
                      {packErrors[pack.id]}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissError(pack.id)}
                      className="shrink-0 text-red-200/70 hover:text-white cursor-pointer"
                      aria-label="Dismiss error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Sleek Action Button */}
                <div className="flex items-center pt-0.5">
                  {isInstalling ? (
                    <div className="relative flex h-9 min-w-[200px] items-center justify-between gap-3 overflow-hidden rounded-[10px] border border-white/20 bg-black/55 backdrop-blur-md px-3.5">
                      <div
                        className="bento-progress-fill absolute inset-y-0 left-0"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                      <span className="relative z-10 inline-flex items-center gap-2 text-[11px] font-semibold text-white truncate">
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#fbbf24]" />
                        {progress?.step || `Installing ${pct}%`}
                      </span>
                      <span className="relative z-10 text-[11px] font-semibold text-zinc-200 tabular-nums">
                        {pct}%
                      </span>
                    </div>
                  ) : installedInst ? (
                    <button
                      id={`pack-play-${pack.id}`}
                      type="button"
                      disabled={isLaunchBusy}
                      onClick={() => onPlayPack(installedInst.id)}
                      className="bento-btn-accent inline-flex h-9 items-center justify-center gap-2 rounded-[10px] px-5 text-[12px] font-bold disabled:opacity-45 cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Play
                    </button>
                  ) : (
                    <button
                      id={`pack-install-${pack.id}`}
                      type="button"
                      onClick={() => onInstallPack(pack, includeOptional)}
                      className="bento-btn-accent inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] px-5 text-[12px] font-bold cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Install
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
