import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Loader2, Trash2, Package, Check } from 'lucide-react';
import { api } from '../lib/tauri';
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
      <div className="flex h-full w-full items-center justify-center p-6">
        <div className="glass-panel flex h-[220px] w-[360px] items-center justify-center rounded-2xl font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-500">
          NO PROFILE
        </div>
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
    <div className="flex h-full w-full px-0 py-4 lg:py-5">
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              MODS
            </h1>
            <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[10px] uppercase tracking-wider text-[var(--ll-accent)]">
              {selectedInstance.mcVersion} • {selectedInstance.loader}
            </span>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-black/40 p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('browse')}
              className={`rounded-md px-3 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                subTab === 'browse'
                  ? 'bg-white/[0.1] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              BROWSE
            </button>
            <button
              type="button"
              onClick={() => setSubTab('installed')}
              className={`rounded-md px-3 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                subTab === 'installed'
                  ? 'bg-white/[0.1] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              INSTALLED ({installed.length})
            </button>
          </div>
        </div>

        {subTab === 'browse' ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-5 py-3">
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
                  placeholder="SEARCH MODRINTH"
                  className="glass-input h-8 w-full rounded-lg pl-8 pr-3 font-mono-code text-[11px] tracking-wider"
                />
              </div>

              <div className="flex items-center gap-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id || 'all'}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-md border px-2 py-1 font-mono-code text-[9.5px] font-semibold tracking-wider transition-colors cursor-pointer ${
                      category === c.id
                        ? 'border-[var(--ll-accent)]/50 accent-tint-soft'
                        : 'border-white/[0.07] text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="glass-input h-8 rounded-lg px-2.5 font-mono-code text-[10px] uppercase tracking-wider"
                aria-label="Sort"
              >
                <option value="downloads">POPULAR</option>
                <option value="relevance">RELEVANT</option>
                <option value="updated">UPDATED</option>
                <option value="newest">NEWEST</option>
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {searching ? (
                <div className="flex h-full items-center justify-center gap-2 font-mono-code text-[11px] uppercase tracking-wider text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--ll-accent)]" />
                  LOADING
                </div>
              ) : results.length === 0 ? (
                <div className="flex h-full items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  NO RESULTS
                </div>
              ) : (
                results.map((hit) => {
                  const already = isModInstalled(hit);
                  const installing = installingId === hit.projectId;
                  return (
                    <div
                      key={hit.projectId}
                      className="flex items-center gap-3.5 px-5 py-2.5 hover:bg-white/[0.03] transition-colors"
                    >
                      {hit.iconUrl ? (
                        <img
                          src={hit.iconUrl}
                          alt=""
                          className="h-8 w-8 shrink-0 rounded-md border border-white/[0.08] bg-black/50 object-cover"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-black/50 text-zinc-500">
                          <Package className="h-4 w-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 flex items-center gap-2.5">
                        <span className="truncate font-display text-[13.5px] font-semibold text-zinc-100">
                          {hit.title}
                        </span>
                        <span className="hidden sm:inline shrink-0 font-mono-code text-[10px] text-zinc-500">
                          {formatDownloads(hit.downloads)}
                        </span>
                      </div>

                      {hit.latestVersion && (
                        <span className="hidden md:inline shrink-0 rounded bg-white/[0.06] px-2 py-0.5 font-mono-code text-[10px] text-zinc-400 max-w-[140px] truncate">
                          {hit.latestVersion}
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={already || installing}
                        onClick={() => handleInstall(hit)}
                        className={`inline-flex h-7 w-[92px] shrink-0 items-center justify-center gap-1 rounded-md font-mono-code text-[10px] font-bold uppercase tracking-wider transition-colors ${
                          already
                            ? 'border border-[#10B981]/35 bg-[#10B981]/12 text-[#10B981] cursor-default'
                            : 'accent-btn disabled:opacity-60 cursor-pointer'
                        }`}
                      >
                        {installing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : already ? (
                          <>
                            <Check className="h-3 w-3" />
                            INSTALLED
                          </>
                        ) : (
                          'INSTALL'
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {installed.length === 0 ? (
              <div className="flex h-full items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                EMPTY
              </div>
            ) : (
              installed.map((mod) => (
                <div
                  key={mod.fileName}
                  className="flex items-center justify-between gap-4 px-5 py-2.5 hover:bg-white/[0.03]"
                >
                  <span
                    className={`min-w-0 flex-1 truncate font-mono-code text-[12px] ${
                      mod.enabled ? 'text-zinc-100' : 'text-zinc-600 line-through'
                    }`}
                  >
                    {mod.fileName}
                  </span>
                  <span className="shrink-0 font-mono-code text-[10.5px] text-zinc-500">
                    {formatBytes(mod.sizeBytes)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleMod(mod)}
                      className={`h-7 w-12 rounded-md border font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                        mod.enabled
                          ? 'border-[#10B981]/40 bg-[#10B981]/12 text-[#10B981]'
                          : 'border-white/[0.08] text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {mod.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMod(mod)}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-zinc-500 hover:border-[#EF4444]/40 hover:text-[#EF4444] cursor-pointer"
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
      </div>
    </div>
  );
}
