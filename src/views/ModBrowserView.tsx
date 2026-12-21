import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Loader2, Trash2, Package, Check, Download } from 'lucide-react';
import { api } from '../lib/tauri';
import { BentoCard } from '../components/BentoCard';
import type { InstalledMod, Instance, ModrinthModHit } from '../types/launcher';

interface ModBrowserViewProps {
  selectedInstance: Instance | null;
  onModsChanged: () => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

const CATEGORIES = [
  { id: '', label: 'ALL' },
  { id: 'optimization', label: 'PERF' },
  { id: 'utility', label: 'UTIL' },
  { id: 'library', label: 'LIB' },
  { id: 'decoration', label: 'VISUAL' },
  { id: 'worldgen', label: 'WORLD' },
];

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function ModBrowserView({
  selectedInstance,
  onModsChanged,
  onNotify,
}: ModBrowserViewProps) {
  const [subTab, setSubTab] = useState<'browse' | 'installed'>('browse');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('downloads');
  const [results, setResults] = useState<ModrinthModHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installed, setInstalled] = useState<InstalledMod[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedSlugs, setInstalledSlugs] = useState<Set<string>>(new Set());
  const searchSeqRef = useRef(0);
  const installedSeqRef = useRef(0);

  const selectedId = selectedInstance?.id ?? null;

  useEffect(() => {
    setInstalledSlugs(new Set());
    setResults([]);
  }, [selectedId]);

  const refreshInstalled = useCallback(async () => {
    const seq = ++installedSeqRef.current;
    if (!selectedInstance) {
      setInstalled([]);
      return;
    }
    try {
      const list = await api.listInstanceMods(selectedInstance.id);
      if (installedSeqRef.current === seq) {
        setInstalled(list);
      }
    } catch {
      if (installedSeqRef.current === seq) {
        setInstalled([]);
      }
    }
  }, [selectedInstance]);

  useEffect(() => {
    refreshInstalled();
    return () => {
      installedSeqRef.current += 1;
    };
  }, [refreshInstalled]);

  const runSearch = useCallback(async () => {
    if (!selectedInstance) return;
    const seq = ++searchSeqRef.current;
    setSearching(true);
    try {
      const res = await api.searchModrinthMods({
        query,
        mcVersion: selectedInstance.mcVersion,
        loader: selectedInstance.loader,
        category: category || undefined,
        sort,
        limit: 25,
      });
      if (searchSeqRef.current === seq) {
        setResults(res.hits);
      }
    } catch (err) {
      if (searchSeqRef.current === seq) {
        onNotify(err instanceof Error ? err.message : 'SEARCH FAILED', 'error');
      }
    } finally {
      if (searchSeqRef.current === seq) {
        setSearching(false);
      }
    }
  }, [selectedInstance, query, category, sort, onNotify]);

  useEffect(() => {
    if (subTab === 'browse' && selectedInstance) {
      const timer = window.setTimeout(runSearch, 180);
      return () => {
        window.clearTimeout(timer);
        searchSeqRef.current += 1;
      };
    }
    return undefined;
  }, [subTab, selectedInstance, runSearch]);

  if (!selectedInstance) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <BentoCard className="flex h-[180px] w-[320px] items-center justify-center text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          NO PROFILE
        </BentoCard>
      </div>
    );
  }

  const handleInstall = async (hit: ModrinthModHit) => {
    setInstallingId(hit.projectId);
    try {
      await api.installModrinthMod(selectedInstance.id, hit.projectId);
      setInstalledSlugs((prev) => new Set(prev).add(hit.slug.toLowerCase()));
      await refreshInstalled();
      onModsChanged();
      onNotify(`INSTALLED ${hit.title.toUpperCase()}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'INSTALL FAILED', 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const handleToggleMod = async (mod: InstalledMod) => {
    try {
      await api.toggleInstanceMod(selectedInstance.id, mod.fileName, !mod.enabled);
      await refreshInstalled();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleDeleteMod = async (mod: InstalledMod) => {
    try {
      await api.deleteInstanceMod(selectedInstance.id, mod.fileName);
      const normFile = mod.fileName.toLowerCase().replace(/[-_]/g, '');
      setInstalledSlugs((prev) => {
        const next = new Set(prev);
        for (const slug of prev) {
          if (normFile.includes(slug.replace(/-/g, ''))) {
            next.delete(slug);
          }
        }
        return next;
      });
      await refreshInstalled();
      onModsChanged();
      onNotify(`REMOVED ${mod.displayName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const isModInstalled = (hit: ModrinthModHit) => {
    if (installedSlugs.has(hit.slug.toLowerCase())) return true;
    const norm = hit.slug.toLowerCase().replace(/-/g, '');
    return installed.some((m) =>
      m.fileName.toLowerCase().replace(/[-_]/g, '').includes(norm)
    );
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden">
      {/* Header Bento Tile */}
      <BentoCard className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-white">
            MODS
          </h1>
          <span className="bento-pill-accent rounded-[8px] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider tabular-nums">
            {selectedInstance.mcVersion} · {selectedInstance.loader.toUpperCase()}
          </span>
        </div>

        <div className="bento-inner flex items-center gap-0.5 p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('browse')}
            className={`rounded-[9px] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
              subTab === 'browse'
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            BROWSE
          </button>
          <button
            type="button"
            onClick={() => setSubTab('installed')}
            className={`rounded-[9px] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer tabular-nums ${
              subTab === 'installed'
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            INSTALLED ({installed.length})
          </button>
        </div>
      </BentoCard>

      {/* Main Content Bento Tile */}
      <BentoCard className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {subTab === 'browse' ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-4 py-3 shrink-0">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  id="modrinth-search-input"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') runSearch();
                  }}
                  placeholder="SEARCH"
                  className="bento-input h-8 w-full pl-8 pr-3 text-[11px] font-medium tracking-wider"
                />
              </div>

              <div className="flex items-center gap-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id || 'all'}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-[8px] border px-2 py-1 text-[9.5px] font-semibold tracking-wider transition-colors cursor-pointer ${
                      category === c.id
                        ? 'bento-pill-accent'
                        : 'border-white/[0.08] text-zinc-500 hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="bento-input h-8 px-2.5 text-[10px] font-semibold uppercase tracking-wider"
                aria-label="Sort"
              >
                <option value="downloads">POPULAR</option>
                <option value="relevance">RELEVANT</option>
                <option value="updated">UPDATED</option>
                <option value="newest">NEWEST</option>
              </select>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {searching ? (
                <div className="flex h-full items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  LOADING
                </div>
              ) : results.length === 0 ? (
                <div className="flex h-full items-center justify-center text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                  NO RESULTS
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {results.map((hit) => {
                    const already = isModInstalled(hit);
                    const installing = installingId === hit.projectId;
                    return (
                      <article
                        key={hit.projectId}
                        className="group flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-white/[0.08] bg-[#0c0c0f]/80 transition-all duration-150 hover:border-white/[0.22] hover:bg-[#101014]/90"
                      >
                        {/* Header strip: centered icon over softly blurred darkened copy */}
                        <div className="relative flex h-[92px] w-full shrink-0 items-center justify-center overflow-hidden bg-[#08080a]">
                          {hit.iconUrl ? (
                            <>
                              <img
                                src={hit.iconUrl}
                                alt=""
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover blur-2xl opacity-45 brightness-50 saturate-125 transition-transform duration-300 group-hover:scale-[1.65]"
                              />
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  background:
                                    'linear-gradient(180deg, rgba(12,12,15,0.12) 0%, rgba(12,12,15,0.72) 100%)',
                                }}
                              />
                              <img
                                src={hit.iconUrl}
                                alt=""
                                className="relative z-10 h-12 w-12 shrink-0 rounded-[12px] border border-white/[0.16] bg-black/50 object-cover shadow-[0_8px_24px_rgba(0,0,0,0.6)]"
                              />
                            </>
                          ) : (
                            <>
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  background:
                                    'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.08) 0%, rgba(8,8,10,0.95) 75%)',
                                }}
                              />
                              <div className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] border border-white/[0.12] bg-white/[0.04] text-zinc-400">
                                <Package className="h-5 w-5" strokeWidth={1.6} />
                              </div>
                            </>
                          )}
                        </div>

                        {/* Body */}
                        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-3.5">
                          <div className="min-w-0">
                            <h3 className="truncate text-[14px] font-bold tracking-tight text-white leading-snug">
                              {hit.title}
                            </h3>
                            <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-400">
                              {hit.author}
                            </div>
                            <p className="mt-2 line-clamp-2 min-h-[34px] text-[11.5px] leading-relaxed text-zinc-400/90">
                              {hit.description}
                            </p>
                          </div>

                          {/* Footer: Downloads + compact Install / Installed pill */}
                          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                            <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-medium text-zinc-400 tabular-nums">
                              <Download className="h-3 w-3 shrink-0 text-zinc-500" />
                              <span className="truncate">{formatDownloads(hit.downloads)}</span>
                            </span>

                            <button
                              type="button"
                              disabled={already || installing}
                              onClick={() => handleInstall(hit)}
                              className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-3 text-[10.5px] font-bold tracking-[0.02em] transition-colors ${
                                already
                                  ? 'bento-pill-accent cursor-default'
                                  : 'bento-btn-accent disabled:opacity-60 cursor-pointer'
                              }`}
                            >
                              {installing ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : already ? (
                                <>
                                  <Check className="h-3 w-3 text-[#34d399]" />
                                  Installed
                                </>
                              ) : (
                                'Install'
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {installed.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                EMPTY
              </div>
            ) : (
              installed.map((mod) => (
                <div
                  key={mod.fileName}
                  className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-white/[0.03]"
                >
                  <span
                    className={`min-w-0 flex-1 truncate text-[12px] font-medium ${
                      mod.enabled ? 'text-zinc-100' : 'text-zinc-600 line-through'
                    }`}
                  >
                    {mod.displayName || mod.fileName}
                  </span>
                  <span className="shrink-0 text-[10.5px] text-zinc-500 tabular-nums">
                    {formatBytes(mod.sizeBytes)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleMod(mod)}
                      className={`h-7 w-12 rounded-[8px] border text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                        mod.enabled
                          ? 'bento-pill-accent'
                          : 'border-white/[0.09] text-zinc-500 hover:text-white'
                      }`}
                    >
                      {mod.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMod(mod)}
                      className="bento-btn-ghost flex h-7 w-7 items-center justify-center text-zinc-500 hover:border-[#f87171]/40 hover:text-[#f87171] cursor-pointer"
                      aria-label="Remove mod"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </BentoCard>
    </div>
  );
}
