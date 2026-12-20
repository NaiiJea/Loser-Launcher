import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Play, Download, Loader2 } from 'lucide-react';
import { api } from '../lib/tauri';
import type {
  Instance,
  SignaturePack,
  SignatureProgressEvent,
} from '../types/launcher';

interface PacksViewProps {
  instances: Instance[];
  packProgress: Record<string, SignatureProgressEvent>;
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
  packProgress,
  onInstalled,
  onPlayPack,
  onNotify,
}: PacksViewProps) {
  const [packs, setPacks] = useState<SignaturePack[]>([]);
  const [includeOptional, setIncludeOptional] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [installingIds, setInstallingIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    api
      .getSignaturePacks()
      .then(setPacks)
      .catch(() => setPacks([]));
  }, []);

  const handleInstall = async (pack: SignaturePack) => {
    setInstallingIds((prev) => new Set(prev).add(pack.id));
    try {
      const res = await api.installSignaturePack(pack.id, includeOptional);
      onInstalled(res.instance, res.skippedOptional.length);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'INSTALL FAILED', 'error');
    } finally {
      setInstallingIds((prev) => {
        const next = new Set(prev);
        next.delete(pack.id);
        return next;
      });
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center p-5 lg:p-7">
      <div className="glass-panel flex h-full w-full max-w-[1040px] flex-col rounded-2xl overflow-hidden">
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
                  ? 'border-accent accent-tint-soft'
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

              return (
                <div
                  key={pack.id}
                  id={`pack-card-${pack.id}`}
                  className={`flex flex-col rounded-xl border p-4 transition-colors ${
                    installedInst
                      ? 'border-[#10B981]/35 bg-white/[0.04]'
                      : 'll-card hover:border-white/[0.16]'
                  }`}
                >
                  {/* Top Row: Name + Tag Pill */}
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 break-words font-display text-[17px] font-bold tracking-tight text-white">
                      {pack.name}
                    </h2>
                    <span className="shrink-0 rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-200">
                      {pack.tag}
                    </span>
                  </div>

                  {/* Monospace Metadata */}
                  <div className="mt-2 font-mono-code text-[11px] uppercase tracking-[0.1em] text-zinc-400">
                    <span className="text-zinc-200">{pack.mcVersion}</span>
                    <span className="mx-1.5 text-zinc-600">•</span>
                    <span className={pack.loader === 'ornithe' ? 'text-[#F59E0B]' : 'text-[var(--ll-accent)]'}>
                      {pack.loader}
                    </span>
                    <span className="mx-1.5 text-zinc-600">•</span>
                    <span>{formatGb(pack.recommendedRamMb)}</span>
                  </div>

                  {/* Expandable Mod List */}
                  <div className="mt-3.5">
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

                  {/* Action Button / Inline Progress */}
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
                        onClick={() => onPlayPack(installedInst.id)}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 font-display text-[12.5px] font-bold uppercase tracking-[0.14em] text-[#03170F] hover:bg-[#34D399] transition-colors cursor-pointer"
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
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
