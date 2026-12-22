import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  FolderOpen,
  Layers,
  Package,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatPlaytime } from '../lib/tauri';
import { getVersionBanner } from '../lib/versionBanners';
import { VersionBanner } from '../components/VersionBanner';
import type { InstalledMod, Instance, LaunchState } from '../types/launcher';

interface InstancesViewProps {
  instances: Instance[];
  selectedInstanceId: string | null;
  launchState: LaunchState;
  onSelect: (id: string) => void;
  onNew: () => void;
  onEdit: (inst: Instance) => void;
  onDelete: (inst: Instance) => void;
  onOpenFolder: (id: string) => void;
  onLaunch: (id: string) => void;
  onInstancesChanged?: () => void;
  onNotify?: (msg: string, type?: 'info' | 'error') => void;
}

type InstanceSortKey = 'lastPlayed' | 'playtime' | 'mcVersion';

function parseTimestamp(value: string | null): number {
  if (!value) return -Infinity;
  const ts = Date.parse(value);
  return Number.isNaN(ts) ? -Infinity : ts;
}

function compareMcVersionsDesc(a: string, b: string): number {
  const partsA = a.split(/[^0-9]+/).filter(Boolean).map(Number);
  const partsB = b.split(/[^0-9]+/).filter(Boolean).map(Number);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (partsB[i] ?? 0) - (partsA[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a, undefined, { numeric: true });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function InstancesView({
  instances,
  selectedInstanceId,
  launchState,
  onSelect,
  onNew,
  onEdit,
  onDelete,
  onOpenFolder,
  onLaunch,
  onInstancesChanged,
  onNotify,
}: InstancesViewProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<InstanceSortKey>('lastPlayed');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mods, setMods] = useState<InstalledMod[]>([]);
  const [loadingMods, setLoadingMods] = useState(false);
  const modsReqSeqRef = useRef(0);

  const selectedInstance = useMemo(
    () => instances.find((i) => i.id === selectedInstanceId) ?? instances[0] ?? null,
    [instances, selectedInstanceId]
  );

  const loadMods = useCallback(async () => {
    const seq = ++modsReqSeqRef.current;
    if (!selectedInstance) {
      setMods([]);
      setLoadingMods(false);
      return;
    }
    setLoadingMods(true);
    try {
      const list = await api.listInstanceMods(selectedInstance.id);
      if (modsReqSeqRef.current === seq) {
        setMods(list);
      }
    } catch {
      if (modsReqSeqRef.current === seq) {
        setMods([]);
      }
    } finally {
      if (modsReqSeqRef.current === seq) {
        setLoadingMods(false);
      }
    }
  }, [selectedInstance]);

  useEffect(() => {
    loadMods();
    return () => {
      modsReqSeqRef.current += 1;
    };
  }, [loadMods]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = q
      ? instances.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.mcVersion.toLowerCase().includes(q) ||
            i.loader.toLowerCase().includes(q)
        )
      : [...instances];

    matched.sort((a, b) => {
      if (sortBy === 'lastPlayed') {
        const diff = parseTimestamp(b.lastPlayed) - parseTimestamp(a.lastPlayed);
        if (diff !== 0) return diff;
      } else if (sortBy === 'playtime') {
        const diff = (b.totalPlaytimeSecs ?? 0) - (a.totalPlaytimeSecs ?? 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'mcVersion') {
        const diff = compareMcVersionsDesc(a.mcVersion, b.mcVersion);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return matched;
  }, [instances, query, sortBy]);

  const busy = launchState.state === 'Downloading' || launchState.state === 'Running';
  const confirming = selectedInstance ? confirmDeleteId === selectedInstance.id : false;

  const handleToggleMod = async (mod: InstalledMod) => {
    if (!selectedInstance) return;
    try {
      await api.toggleInstanceMod(selectedInstance.id, mod.fileName, !mod.enabled);
      await loadMods();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleDeleteMod = async (fileName: string) => {
    if (!selectedInstance) return;
    try {
      await api.deleteInstanceMod(selectedInstance.id, fileName);
      await loadMods();
      onInstancesChanged?.();
      onNotify?.('DELETED');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  return (
    <div className="flex h-full w-full gap-4 overflow-hidden select-none">
      {/* Left: Clean 2-column visual card grid */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[18px] font-bold tracking-tight text-white">Profiles</h1>
            <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-semibold text-zinc-400 tabular-nums">
              {instances.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search profiles"
                aria-label="Search profiles"
                className="bento-input h-8 w-[160px] sm:w-[195px] pl-8 pr-7 text-[12px]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="relative">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as InstanceSortKey)}
                aria-label="Sort profiles"
                className="bento-input h-8 appearance-none pl-7 pr-6 text-[12px] cursor-pointer"
              >
                <option value="lastPlayed">Last Played</option>
                <option value="playtime">Playtime</option>
                <option value="mcVersion">MC Version</option>
              </select>
            </div>

            <button
              id="instances-new-btn"
              type="button"
              onClick={onNew}
              className="bento-btn-accent inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3.5 text-[12px] font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              New
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 rounded-[18px] border border-white/[0.08] bg-white/[0.02]">
              <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-white/[0.1] bg-white/[0.04] text-zinc-400">
                <Layers className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <span className="text-[12px] font-medium text-zinc-500">No profiles found</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2">
              {filtered.map((inst) => {
                const isSelected = inst.id === selectedInstance?.id;
                const banner = getVersionBanner(inst.mcVersion);
                return (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onSelect(inst.id);
                    }}
                    className={`group relative h-[146px] w-full overflow-hidden rounded-[16px] text-left transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'border border-white/95 shadow-[0_12px_32px_rgba(0,0,0,0.65)] opacity-100'
                        : 'border border-white/[0.1] opacity-80 hover:opacity-100 hover:border-white/35'
                    }`}
                    aria-pressed={isSelected}
                  >
                    <VersionBanner
                      src={banner.src}
                      fallbackSrc={banner.fallbackSrc}
                      scrim="none"
                      className="pointer-events-none absolute inset-0"
                      imgClassName="transition-transform duration-300 group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(5,5,5,0.12) 0%, rgba(5,5,5,0.34) 48%, rgba(5,5,5,0.92) 100%)',
                      }}
                    />

                    {/* Top-left loader pill */}
                    <span className="absolute left-3 top-3 z-10 rounded-full border border-white/[0.18] bg-black/55 backdrop-blur-md px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-100">
                      {inst.loader}
                    </span>

                    {/* Bottom title + compact metadata */}
                    <div className="relative z-10 flex h-full flex-col justify-end p-3.5">
                      <div className="truncate text-[15px] font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                        {inst.name}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] font-medium text-zinc-300/90 tabular-nums">
                        <span className="truncate">
                          {inst.mcVersion} · {inst.modCount} mods
                        </span>
                        <span className="shrink-0 text-zinc-400">
                          {formatPlaytime(inst.totalPlaytimeSecs)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}

              {/* Balanced dashed + New Profile card */}
              <button
                type="button"
                onClick={onNew}
                className="group flex h-[146px] w-full flex-col items-center justify-center gap-2 rounded-[16px] border border-dashed border-white/[0.14] bg-white/[0.015] text-zinc-400 transition-all duration-150 hover:border-white/[0.32] hover:bg-white/[0.04] hover:text-white cursor-pointer"
                aria-label="Create new profile"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.05] text-zinc-300 group-hover:bg-white/[0.1] group-hover:text-white transition-colors">
                  <Plus className="h-4 w-4" strokeWidth={2} />
                </div>
                <span className="text-[12.5px] font-semibold tracking-tight">New Profile</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Sticky preview panel */}
      <aside className="sticky top-0 flex h-full w-[340px] lg:w-[400px] shrink-0 flex-col overflow-hidden rounded-[18px] border border-white/[0.1] bg-[#0a0a0c]/85 backdrop-blur-xl">
        {selectedInstance ? (
          (() => {
            const banner = getVersionBanner(selectedInstance.mcVersion);
            return (
              <>
                {/* Banner Header */}
                <div className="relative h-[168px] shrink-0 w-full overflow-hidden">
                  <VersionBanner
                    src={banner.src}
                    fallbackSrc={banner.fallbackSrc}
                    scrim="none"
                    className="pointer-events-none absolute inset-0"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(10,10,12,0.12) 0%, rgba(10,10,12,0.48) 54%, rgba(10,10,12,0.98) 100%)',
                    }}
                  />

                  <div className="absolute inset-x-5 bottom-4 z-10 min-w-0">
                    <h2 className="truncate text-2xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]">
                      {selectedInstance.name}
                    </h2>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] tabular-nums">
                      <span className="rounded-full border border-white/[0.2] bg-black/55 backdrop-blur-md px-2.5 py-0.5 text-white">
                        {selectedInstance.mcVersion}
                      </span>
                      <span className="rounded-full border border-white/[0.14] bg-black/50 backdrop-blur-md px-2.5 py-0.5 text-zinc-200">
                        {selectedInstance.loader}
                      </span>
                      <span className="rounded-full border border-white/[0.14] bg-black/50 backdrop-blur-md px-2.5 py-0.5 text-zinc-300">
                        {selectedInstance.ramMaxMb} MB
                      </span>
                      <span className="rounded-full border border-white/[0.14] bg-black/50 backdrop-blur-md px-2.5 py-0.5 text-zinc-300">
                        {formatPlaytime(selectedInstance.totalPlaytimeSecs)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Primary Actions */}
                <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] px-5 py-3.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onLaunch(selectedInstance.id)}
                    className="bento-btn-accent inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-[10px] text-[12.5px] font-bold disabled:opacity-45 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Launch
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFolder(selectedInstance.id)}
                    className="bento-btn-ghost flex h-10 w-10 items-center justify-center rounded-[10px] cursor-pointer"
                    title="Open folder"
                    aria-label="Open folder"
                  >
                    <FolderOpen className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(selectedInstance)}
                    className="bento-btn-ghost flex h-10 w-10 items-center justify-center rounded-[10px] cursor-pointer"
                    title="Edit profile"
                    aria-label="Edit profile"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                  {confirming ? (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onDelete(selectedInstance);
                      }}
                      className="h-10 rounded-[10px] border border-red-500/45 bg-red-500/20 px-3 text-[11px] font-bold uppercase tracking-wider text-red-200 hover:bg-red-500/35 transition-colors cursor-pointer"
                    >
                      Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedInstance.id)}
                      className="bento-btn-ghost flex h-10 w-10 items-center justify-center rounded-[10px] text-zinc-400 hover:border-[#f87171]/45 hover:text-[#f87171] cursor-pointer"
                      title="Delete profile"
                      aria-label="Delete profile"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Installed Mods List */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4">
                  <div className="mb-2.5 flex shrink-0 items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                      Installed Mods
                    </span>
                    <span className="rounded-full bg-white/[0.08] px-2 py-[1px] text-[10px] font-semibold text-zinc-400 tabular-nums">
                      {mods.length}
                    </span>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                    {loadingMods ? (
                      <div className="flex h-full items-center justify-center text-[11px] font-medium text-zinc-500">
                        Loading mods…
                      </div>
                    ) : mods.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
                        <Package className="h-5 w-5 opacity-60" strokeWidth={1.6} />
                        <span className="text-[11.5px]">No mods installed</span>
                      </div>
                    ) : (
                      mods.map((mod) => (
                        <div
                          key={mod.fileName}
                          className="flex items-center justify-between gap-2.5 rounded-[11px] border border-white/[0.07] bg-white/[0.03] px-3 py-2"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                mod.enabled
                                  ? 'bg-[#34d399]'
                                  : 'border border-zinc-500 bg-transparent'
                              }`}
                            />
                            <span
                              className={`truncate text-[12px] font-medium ${
                                mod.enabled ? 'text-zinc-100' : 'text-zinc-500 line-through'
                              }`}
                            >
                              {mod.displayName || mod.fileName}
                            </span>
                            <span className="shrink-0 text-[10px] text-zinc-500 tabular-nums">
                              {formatBytes(mod.sizeBytes)}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleMod(mod)}
                              className={`rounded-[7px] border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                                mod.enabled
                                  ? 'bento-pill-accent'
                                  : 'border-white/[0.1] text-zinc-500 hover:text-white'
                              }`}
                            >
                              {mod.enabled ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMod(mod.fileName)}
                              className="flex h-6 w-6 items-center justify-center rounded-[7px] border border-white/[0.08] text-zinc-500 hover:border-[#f87171]/40 hover:text-[#f87171] transition-colors cursor-pointer"
                              aria-label="Delete mod"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            );
          })()
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-zinc-400">
              <Layers className="h-5 w-5" strokeWidth={1.6} />
            </div>
            <span className="text-[12px] font-medium text-zinc-400">No profile selected</span>
            <button
              type="button"
              onClick={onNew}
              className="bento-btn-accent inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[12px] font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              New Profile
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
