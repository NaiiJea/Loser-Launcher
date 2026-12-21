import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Play, Download, Loader2, AlertCircle, X } from 'lucide-react';
import { api, formatError } from '../lib/tauri';
import { PackIcon } from '../components/PackIcon';
import { getVersionThumbnail } from '../lib/versionThumbnails';
import type {
  Instance,
  LaunchState,
  SignaturePack,
  SignatureProgressEvent,
} from '../types/launcher';

interface PacksViewProps {
  instances: Instance[];
  launchState: LaunchState;
  packProgress: Record<string, SignatureProgressEvent>;
  onPackInstallSettled: (packId: string) => void;
  onInstalled: (instance: Instance, skippedCount: number) => void;
  onPlayPack: (instanceId: string) => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
}

export function PacksView({
  instances,
  launchState,
  packProgress,
  onPackInstallSettled,
  onInstalled,
  onPlayPack,
  onNotify,
}: PacksViewProps) {
  const [packs, setPacks] = useState<SignaturePack[]>([]);
  const [includeOptional, setIncludeOptional] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [installingIds, setInstallingIds] = useState<Set<string>>(new Set());
  const [packErrors, setPackErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    api
      .getSignaturePacks()
      .then((list) => {
        if (!cancelled) setPacks(list);
      })
      .catch(() => {
        if (!cancelled) setPacks([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isLaunchBusy =
    launchState.state === 'Downloading' || launchState.state === 'Running';

  const handleInstall = async (pack: SignaturePack) => {
    setPackErrors((prev) => {
      if (!(pack.id in prev)) return prev;
      const next = { ...prev };
      delete next[pack.id];
      return next;
    });
    setInstallingIds((prev) => new Set(prev).add(pack.id));
    try {
      const res = await api.installSignaturePack(pack.id, includeOptional);
      onInstalled(res.instance, res.skippedOptional.length);
    } catch (err) {
      const message = formatError(err, 'Installation failed');
      console.error(`[Signature Packs] Failed to install ${pack.id}:`, err);
      setPackErrors((prev) => ({ ...prev, [pack.id]: message }));
      onNotify(message, 'error');
    } finally {
      onPackInstallSettled(pack.id);
      setInstallingIds((prev) => {
        const next = new Set(prev);
        next.delete(pack.id);
        return next;
      });
    }
  };

  return (
    <div className="flex h-full w-full px-0 py-4 lg:py-5">
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              SIGNATURE PACKS
            </h1>
            <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[10px] text-zinc-400">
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
            <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300">
              OPTIONAL MODS
            </span>
            <span
              className={`relative h-5 w-9 rounded-full border transition-colors ${
                includeOptional
                  ? 'border-[var(--ll-accent)]/60 bg-[var(--ll-accent)]/25'
                  : 'border-white/[0.12] bg-black/50'
              }`}
            >
              <span
                className={`absolute top-1/2 -translate-y-1/2 h-3.5 w-3.5 rounded-full transition-all ${
                  includeOptional
                    ? 'left-[18px] bg-[var(--ll-accent)]'
                    : 'left-[2px] bg-zinc-500'
                }`}
              />
            </span>
          </button>
        </div>

        {/* 2x2 Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {packs.map((pack) => {
              const installedInst = instances.find((i) => i.signaturePackId === pack.id) ?? null;
              const isInstalling = installingIds.has(pack.id);
              const progress = packProgress[pack.id];
              const pct = progress && !progress.done ? progress.percent : 0;
              const isExpanded = Boolean(expanded[pack.id]);
              const activeModCount = pack.mods.filter((m) => m.required || includeOptional).length;
              const thumb = getVersionThumbnail(pack.mcVersion);

              return (
                <div
                  key={pack.id}
                  id={`pack-card-${pack.id}`}
                  className={`flex flex-col rounded-xl border overflow-hidden transition-colors ${
                    installedInst
                      ? 'border-[#10B981]/35 bg-white/[0.04]'
                      : 'll-card hover:border-white/[0.18]'
                  }`}
                >
                  <div className="relative h-24 w-full overflow-hidden border-b border-white/[0.07] bg-black">
                    <img
                      src={thumb.src}
                      alt={pack.mcVersion}
                      className="h-full w-full object-cover object-center opacity-90"
                    />
                    <div
                      className="absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(6,6,8,0.08) 0%, rgba(6,6,8,0.52) 66%, rgba(6,6,8,0.92) 100%)',
                      }}
                    />

                    <span className="absolute right-3 top-3 rounded-md border border-white/[0.14] bg-black/70 px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-100 backdrop-blur-sm">
                      {pack.tag}
                    </span>

                    <div className="absolute bottom-2.5 left-3 flex items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/[0.15] bg-[#0B0B0E]/90 shadow-lg backdrop-blur-sm">
                        <PackIcon packId={pack.id} size={32} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="truncate font-display text-[16.5px] font-bold tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                          {pack.name}
                        </h2>
                        <div className="font-mono-code text-[10.5px] uppercase tracking-[0.1em] text-zinc-300">
                          <span className="text-white">{pack.mcVersion}</span>
                          <span className="mx-1.5 text-zinc-500">•</span>
                          <span className="text-[var(--ll-accent)]">{pack.loader}</span>
                          <span className="mx-1.5 text-zinc-500">•</span>
                          <span>{formatGb(pack.recommendedRamMb)}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col p-4 pt-3">
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [pack.id]: !prev[pack.id] }))
                        }
                        className="inline-flex items-center gap-1.5 font-mono-code text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                      >
                        {activeModCount} / {pack.mods.length} MODS
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 max-h-[140px] overflow-y-auto rounded-lg border border-white/[0.07] bg-black/45 p-1.5 space-y-0.5">
                          {pack.mods.map((mod) => {
                            const muted = !mod.required && !includeOptional;
                            return (
                              <div
                                key={mod.slug}
                                className={`flex items-center justify-between rounded px-2 py-1 font-mono-code text-[11px] ${
                                  muted ? 'text-zinc-600 line-through' : 'text-zinc-200'
                                }`}
                              >
                                <span className="truncate">{mod.slug}</span>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-[1px] text-[9px] font-semibold tracking-wider ${
                                    mod.required
                                      ? 'accent-tint-soft'
                                      : muted
                                        ? 'bg-white/[0.03] text-zinc-600'
                                        : 'bg-white/[0.07] text-zinc-400'
                                  }`}
                                >
                                  {mod.required ? 'REQ' : 'OPT'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {packErrors[pack.id] && (
                      <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-[11px] text-red-200">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                        <span className="min-w-0 flex-1 break-words font-mono-code leading-relaxed">
                          {packErrors[pack.id]}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPackErrors((prev) => {
                              const next = { ...prev };
                              delete next[pack.id];
                              return next;
                            })
                          }
                          className="shrink-0 text-red-300/70 hover:text-red-100 cursor-pointer"
                          aria-label="Dismiss error"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="mt-4 pt-1">
                      {isInstalling ? (
                        <div className="relative flex h-10 w-full items-center justify-center overflow-hidden rounded-lg border border-white/[0.14] bg-black/60 px-3">
                          <div
                            className="absolute inset-y-0 left-0 ll-progress-fill"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                          <span className="relative z-10 inline-flex items-center gap-2 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ll-accent)] truncate">
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                            {progress?.step || 'PREPARING...'}
                          </span>
                        </div>
                      ) : installedInst ? (
                        <button
                          id={`pack-play-${pack.id}`}
                          type="button"
                          disabled={isLaunchBusy}
                          onClick={() => onPlayPack(installedInst.id)}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 font-display text-[12.5px] font-bold uppercase tracking-[0.14em] text-[#03170F] hover:bg-[#34D399] disabled:opacity-45 transition-colors cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          PLAY
                        </button>
                      ) : (
                        <button
                          id={`pack-install-${pack.id}`}
                          type="button"
                          onClick={() => handleInstall(pack)}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg accent-btn px-4 font-display text-[12.5px] font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          INSTALL
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
