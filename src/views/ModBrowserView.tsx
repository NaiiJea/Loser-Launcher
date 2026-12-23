import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Loader2, Trash2, Package, Check, Download, AlertTriangle, X } from 'lucide-react';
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

const LOADER_OPTIONS = [
  { id: '', label: 'All Loaders' },
  { id: 'fabric', label: 'Fabric' },
  { id: 'ornithe', label: 'Ornithe' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'quilt', label: 'Quilt' },
];

const KNOWN_LOADERS = new Set(['fabric', 'ornithe', 'forge', 'neoforge', 'quilt']);

interface ModCompatibility {
  versionMismatch: boolean;
  loaderMismatch: boolean;
  badge: string | null;
}

function checkModCompatibility(
  hit: ModrinthModHit,
  instance: Instance | null
): ModCompatibility {
  if (!instance) {
    return { versionMismatch: false, loaderMismatch: false, badge: null };
  }

  const versionList = hit.versions ?? [];
  const versionMismatch =
    versionList.length > 0 && !versionList.includes(instance.mcVersion);

  const instanceLoader = instance.loader.toLowerCase();
  const modLoaders = hit.categories
    .map((c) => c.toLowerCase())
    .filter((c) => KNOWN_LOADERS.has(c));

  let loaderMismatch = false;
  if (instanceLoader !== 'vanilla' && modLoaders.length > 0) {
    if (instanceLoader === 'ornithe') {
      loaderMismatch =
        !modLoaders.includes('ornithe') && !modLoaders.includes('fabric');
    } else {
      loaderMismatch = !modLoaders.includes(instanceLoader);
    }
  }

  let badge: string | null = null;
  if (versionMismatch && loaderMismatch) {
    badge = 'DIFF VERSION/LOADER';
  } else if (versionMismatch) {
    badge = 'DIFF VERSION';
  } else if (loaderMismatch) {
    badge = 'DIFF LOADER';
  }

  return { versionMismatch, loaderMismatch, badge };
}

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
  const [matchInstance, setMatchInstance] = useState(Boolean(selectedInstance));
  const [filterVersion, setFilterVersion] = useState(selectedInstance?.mcVersion ?? '');
  const [filterLoader, setFilterLoader] = useState(
    selectedInstance && selectedInstance.loader !== 'Vanilla'
      ? selectedInstance.loader.toLowerCase()
      : ''
  );
  const [mcVersions, setMcVersions] = useState<string[]>([]);
  const [results, setResults] = useState<ModrinthModHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installed, setInstalled] = useState<InstalledMod[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedSlugs, setInstalledSlugs] = useState<Set<string>>(new Set());
  const [pendingMismatch, setPendingMismatch] = useState<{
    hit: ModrinthModHit;
    compat: ModCompatibility;
  } | null>(null);
  const searchSeqRef = useRef(0);
  const installedSeqRef = useRef(0);

  const selectedId = selectedInstance?.id ?? null;

  useEffect(() => {
    let active = true;
    api
      .getMinecraftVersions()
      .then((list) => {
        if (!active) return;
        const releases = list
          .filter((v) => v.versionType === 'release')
          .map((v) => v.id);
        setMcVersions(releases);
      })
      .catch(() => {
        if (active) setMcVersions([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setInstalledSlugs(new Set());
    setPendingMismatch(null);
    if (selectedInstance) {
      setMatchInstance(true);
      setFilterVersion(selectedInstance.mcVersion);
      setFilterLoader(
        selectedInstance.loader === 'Vanilla'
          ? ''
          : selectedInstance.loader.toLowerCase()
      );
    } else {
      setMatchInstance(false);
      setFilterVersion('');
      setFilterLoader('');
    }
    // Only reset filters when switching the selected instance ID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const versionOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (v: string) => {
      const trimmed = v.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      out.push(trimmed);
    };
    if (selectedInstance) push(selectedInstance.mcVersion);
    if (filterVersion) push(filterVersion);
    mcVersions.forEach(push);
    return out;
  }, [selectedInstance, filterVersion, mcVersions]);

  const effectiveMcVersion =
    matchInstance && selectedInstance ? selectedInstance.mcVersion : filterVersion;
  const effectiveLoader =
    matchInstance && selectedInstance
      ? selectedInstance.loader === 'Vanilla'
        ? ''
        : selectedInstance.loader.toLowerCase()
      : filterLoader;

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
    const seq = ++searchSeqRef.current;
    setSearching(true);
    try {
      const res = await api.searchModrinthMods({
        query,
        mcVersion: effectiveMcVersion,
        loader: effectiveLoader,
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
  }, [query, effectiveMcVersion, effectiveLoader, category, sort, onNotify]);

  useEffect(() => {
    if (subTab === 'browse') {
      const timer = window.setTimeout(runSearch, 180);
      return () => {
        window.clearTimeout(timer);
        searchSeqRef.current += 1;
      };
    }
    return undefined;
  }, [subTab, runSearch]);

  const handleToggleMatchInstance = () => {
    if (!selectedInstance) return;
    setMatchInstance(true);
    setFilterVersion(selectedInstance.mcVersion);
    setFilterLoader(
      selectedInstance.loader === 'Vanilla'
        ? ''
        : selectedInstance.loader.toLowerCase()
    );
  };

  const handleSelectAllVersionsAndLoaders = () => {
    setMatchInstance(false);
    setFilterVersion('');
    setFilterLoader('');
  };

  const handleVersionChange = (next: string) => {
    setMatchInstance(false);
    setFilterVersion(next);
  };

  const handleLoaderChange = (next: string) => {
    setMatchInstance(false);
    setFilterLoader(next);
  };

  const performInstall = async (
    hit: ModrinthModHit,
    overrides?: { mcVersion?: string; loader?: string }
  ) => {
    if (!selectedInstance) return;
    setInstallingId(hit.projectId);
    try {
      await api.installModrinthMod(selectedInstance.id, hit.projectId, overrides);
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

  const handleInstallClick = (hit: ModrinthModHit, compat: ModCompatibility) => {
    if (!selectedInstance) return;
    if (compat.versionMismatch || compat.loaderMismatch) {
      setPendingMismatch({ hit, compat });
      return;
    }
    void performInstall(hit);
  };

  const handleConfirmMismatchInstall = () => {
    if (!pendingMismatch) return;
    const { hit } = pendingMismatch;
    setPendingMismatch(null);
    void performInstall(hit, {
      mcVersion: effectiveMcVersion,
      loader: effectiveLoader,
    });
  };

  const handleToggleMod = async (mod: InstalledMod) => {
    if (!selectedInstance) return;
    try {
      await api.toggleInstanceMod(selectedInstance.id, mod.fileName, !mod.enabled);
      await refreshInstalled();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleDeleteMod = async (mod: InstalledMod) => {
    if (!selectedInstance) return;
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
          {selectedInstance ? (
            <span className="bento-pill-accent rounded-[8px] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider tabular-nums">
              {selectedInstance.mcVersion} · {selectedInstance.loader.toUpperCase()}
            </span>
          ) : (
            <span className="rounded-[8px] border border-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              NO PROFILE
            </span>
          )}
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
            <div className="flex flex-col gap-2.5 border-b border-white/[0.08] px-4 py-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    id="modrinth-search-input"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void runSearch();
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

              <div className="flex flex-wrap items-center gap-2">
                <div className="bento-inner flex items-center gap-0.5 p-0.5">
                  <button
                    type="button"
                    disabled={!selectedInstance}
                    onClick={handleToggleMatchInstance}
                    className={`rounded-[8px] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-wider transition-colors ${
                      !selectedInstance
                        ? 'text-zinc-600 cursor-not-allowed'
                        : matchInstance
                          ? 'bg-white/[0.12] text-white cursor-pointer'
                          : 'text-zinc-500 hover:text-zinc-200 cursor-pointer'
                    }`}
                  >
                    MATCH INSTANCE
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectAllVersionsAndLoaders}
                    className={`rounded-[8px] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                      !matchInstance && !filterVersion && !filterLoader
                        ? 'bg-white/[0.12] text-white'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    ALL
                  </button>
                </div>

                <select
                  value={effectiveMcVersion}
                  onChange={(e) => handleVersionChange(e.target.value)}
                  className="bento-input h-7 px-2 text-[10px] font-semibold tracking-wider tabular-nums"
                  aria-label="Minecraft version filter"
                >
                  <option value="">All Versions</option>
                  {versionOptions.map((ver) => (
                    <option key={ver} value={ver}>
                      {ver}
                    </option>
                  ))}
                </select>

                <select
                  value={effectiveLoader}
                  onChange={(e) => handleLoaderChange(e.target.value)}
                  className="bento-input h-7 px-2 text-[10px] font-semibold uppercase tracking-wider"
                  aria-label="Mod loader filter"
                >
                  {LOADER_OPTIONS.map((opt) => (
                    <option key={opt.id || 'all'} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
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
                    const already = selectedInstance ? isModInstalled(hit) : false;
                    const installing = installingId === hit.projectId;
                    const compat = checkModCompatibility(hit, selectedInstance);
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

                          {compat.badge && (
                            <span className="absolute right-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[8.5px] font-semibold uppercase tracking-wider text-amber-300 backdrop-blur-sm">
                              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                              {compat.badge}
                            </span>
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
                              disabled={!selectedInstance || already || installing}
                              title={!selectedInstance ? 'Select an instance to install mods' : undefined}
                              onClick={() => handleInstallClick(hit, compat)}
                              className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-3 text-[10.5px] font-bold tracking-[0.02em] transition-colors ${
                                already
                                  ? 'bento-pill-accent cursor-default'
                                  : !selectedInstance
                                    ? 'border border-white/[0.08] bg-white/[0.04] text-zinc-500 cursor-not-allowed'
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
        ) : !selectedInstance ? (
          <div className="flex h-full items-center justify-center text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            NO PROFILE
          </div>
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

      {pendingMismatch && selectedInstance && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mod-mismatch-title"
          onClick={() => setPendingMismatch(null)}
        >
          <div
            className="w-full max-w-[420px] rounded-[18px] border border-white/[0.12] bg-[#0e0e12] p-5 shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-amber-400/25 bg-amber-500/10 text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="mod-mismatch-title"
                    className="text-[13px] font-bold tracking-tight text-white"
                  >
                    Compatibility mismatch
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {pendingMismatch.hit.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingMismatch(null)}
                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-[12px] border border-white/[0.08] bg-black/30 p-3 text-[11.5px] leading-relaxed text-zinc-300">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Active instance</span>
                <span className="font-semibold text-white tabular-nums">
                  {selectedInstance.mcVersion} · {selectedInstance.loader}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Download target</span>
                <span className="font-semibold text-amber-300 tabular-nums">
                  {effectiveMcVersion || 'Any version'} ·{' '}
                  {effectiveLoader ? effectiveLoader.toUpperCase() : 'Any loader'}
                </span>
              </div>
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
              This mod does not list support for your active instance&apos;s{' '}
              {pendingMismatch.compat.versionMismatch && pendingMismatch.compat.loaderMismatch
                ? 'Minecraft version and mod loader'
                : pendingMismatch.compat.versionMismatch
                  ? 'Minecraft version'
                  : 'mod loader'}
              . Installing it may cause crashes or fail to load.
            </p>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingMismatch(null)}
                className="bento-btn-ghost h-8 rounded-[10px] px-3.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMismatchInstall}
                className="h-8 rounded-[10px] border border-amber-400/35 bg-amber-500/20 px-3.5 text-[10.5px] font-semibold uppercase tracking-wider text-amber-200 transition-colors hover:bg-amber-500/30 cursor-pointer"
              >
                Install Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
