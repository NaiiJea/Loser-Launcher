import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Play,
  SlidersHorizontal,
  FolderOpen,
  Trash2,
  Layers,
  Package,
} from 'lucide-react';
import { api, formatPlaytime } from '../lib/tauri';
import { getVersionBanner } from '../lib/versionBanners';
import { BentoCard } from '../components/BentoCard';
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
    if (!q) return instances;
    return instances.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.mcVersion.toLowerCase().includes(q) ||
        i.loader.toLowerCase().includes(q)
    );
  }, [instances, query]);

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
    <div className="flex h-full w-full gap-3 overflow-hidden">
      {/* Left Master List (36% width) */}
      <BentoCard
        as="aside"
        className="flex h-full w-[36%] min-w-[250px] max-w-[380px] shrink-0 flex-col overflow-hidden p-4"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-[13px] font-bold uppercase tracking-[0.16em] text-white">
              PROFILES
            </h1>
            <span className="rounded-[6px] bg-white/[0.07] px-1.5 py-[1px] text-[10px] font-semibold text-zinc-400 tabular-nums">
              {instances.length}
            </span>
          </div>
          <button
            id="instances-new-btn"
            type="button"
            onClick={onNew}
            className="bento-btn-accent inline-flex h-7 items-center gap-1 px-2.5 text-[10.5px] font-bold uppercase tracking-[0.1em] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
            NEW
          </button>
        </div>

        <div className="relative mt-3 shrink-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="SEARCH"
            className="bento-input h-8 w-full pl-8 pr-2.5 text-[11px] font-medium tracking-wider"
          />
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
          {filtered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-zinc-400">
                <Layers className="h-4 w-4" strokeWidth={1.6} />
              </div>
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                NO PROFILES
              </span>
            </div>
          ) : (
            filtered.map((inst) => {
              const isSelected = inst.id === selectedInstance?.id;
              const thumb = getVersionBanner(inst.mcVersion);
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    onSelect(inst.id);
                  }}
                  className={`flex w-full items-center gap-2.5 p-2.5 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bento-inner-active' : 'bento-inner hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-[8px] border border-white/[0.12] bg-black/50">
                    <VersionBanner
                      src={thumb.src}
                      fallbackSrc={thumb.fallbackSrc}
                      scrim="thumb"
                      className="pointer-events-none absolute inset-0"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-semibold text-white">
                        {inst.name}
                      </span>
                      <span className="shrink-0 text-[10px] font-medium text-zinc-400 tabular-nums">
                        {formatPlaytime(inst.totalPlaytimeSecs)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[9.5px] font-medium uppercase tracking-wider text-zinc-400 tabular-nums">
                      <span>{inst.mcVersion}</span>
                      <span className="text-zinc-600">·</span>
                      <span>{inst.loader.toUpperCase()}</span>
                      <span className="text-zinc-600">·</span>
                      <span>{inst.modCount} MODS</span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </BentoCard>

      {/* Right Detail Inspector (64% width) */}
      <BentoCard
        as="section"
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        {selectedInstance ? (
          (() => {
            const banner = getVersionBanner(selectedInstance.mcVersion);
            return (
              <>
                {/* Full-Bleed Version Banner Header Strip */}
                <div className="relative h-[116px] shrink-0 w-full overflow-hidden">
                  {/* Fallback Oversized Version Watermark */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute -right-2 -top-4 text-[112px] font-extrabold leading-none tracking-tighter text-white/[0.04] tabular-nums"
                  >
                    {selectedInstance.mcVersion}
                  </span>

                  <VersionBanner
                    src={banner.src}
                    fallbackSrc={banner.fallbackSrc}
                    scrim="header"
                    className="pointer-events-none absolute inset-0"
                  />

                  <div className="absolute inset-x-5 bottom-3.5 z-10 flex flex-wrap items-end justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-2xl font-bold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
                        {selectedInstance.name}
                      </h2>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onLaunch(selectedInstance.id)}
                        className="bento-btn-accent inline-flex h-9 items-center gap-1.5 px-4 text-[11.5px] font-bold uppercase tracking-[0.14em] disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        PLAY
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFolder(selectedInstance.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.16] bg-[#08080a]/70 backdrop-blur-md text-zinc-200 hover:bg-[#08080a]/90 hover:text-white transition-colors cursor-pointer"
                        title="Folder"
                        aria-label="Open folder"
                      >
                        <FolderOpen className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(selectedInstance)}
                        className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.16] bg-[#08080a]/70 backdrop-blur-md text-zinc-200 hover:bg-[#08080a]/90 hover:text-white transition-colors cursor-pointer"
                        title="Edit"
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
                          className="h-9 rounded-[10px] border border-red-500/45 bg-red-500/25 backdrop-blur-md px-3 text-[10.5px] font-bold uppercase tracking-wider text-red-200 hover:bg-red-500/35 cursor-pointer"
                        >
                          DEL
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selectedInstance.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.16] bg-[#08080a]/70 backdrop-blur-md text-zinc-300 hover:border-[#f87171]/45 hover:text-[#f87171] transition-colors cursor-pointer"
                          title="Delete"
                          aria-label="Delete profile"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inspector Body */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-5 pt-4">
                  {/* 4-Column Metadata Strip */}
                  <div className="grid shrink-0 grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                    <div className="bento-inner px-3 py-2.5">
                      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                        VERSION
                      </div>
                      <div className="mt-0.5 text-[13.5px] font-semibold text-white">
                        {selectedInstance.mcVersion}
                      </div>
                    </div>
                    <div className="bento-inner px-3 py-2.5">
                      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                        LOADER
                      </div>
                      <div className="mt-0.5 text-[13.5px] font-semibold uppercase text-white">
                        {selectedInstance.loader}
                      </div>
                    </div>
                    <div className="bento-inner px-3 py-2.5">
                      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                        RAM
                      </div>
                      <div className="mt-0.5 text-[13.5px] font-semibold text-white">
                        {selectedInstance.ramMaxMb} MB
                      </div>
                    </div>
                    <div className="bento-inner px-3 py-2.5">
                      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                        PLAYTIME
                      </div>
                      <div className="mt-0.5 text-[13.5px] font-semibold text-white">
                        {formatPlaytime(selectedInstance.totalPlaytimeSecs)}
                      </div>
                    </div>
                  </div>

                  {/* Integrated Installed Mods Panel */}
                  <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden border-t border-white/[0.08] pt-3.5">
                    <div className="flex shrink-0 items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                          INSTALLED MODS
                        </span>
                        <span className="rounded-[6px] bg-white/[0.07] px-1.5 py-[1px] text-[9.5px] font-semibold text-zinc-400 tabular-nums">
                          {mods.length}
                        </span>
                      </div>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                      {loadingMods ? (
                        <div className="flex h-full items-center justify-center text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                          LOADING
                        </div>
                      ) : mods.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center gap-2.5">
                          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-zinc-400">
                            <Package className="h-4 w-4" strokeWidth={1.6} />
                          </div>
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                            NO MODS
                          </span>
                        </div>
                      ) : (
                        mods.map((mod) => (
                          <div
                            key={mod.fileName}
                            className="bento-inner flex items-center justify-between gap-3 px-3 py-2"
                          >
                            <div className="min-w-0 flex items-center gap-2.5">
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
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleMod(mod)}
                                className={`rounded-[7px] border px-2.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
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
                                className="bento-btn-ghost flex h-6 w-6 items-center justify-center text-zinc-500 hover:border-[#f87171]/40 hover:text-[#f87171] cursor-pointer"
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
                </div>
              </>
            );
          })()
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-zinc-400">
              <Layers className="h-4 w-4" strokeWidth={1.6} />
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              NO PROFILE SELECTED
            </span>
            <button
              type="button"
              onClick={onNew}
              className="bento-btn-accent inline-flex h-9 items-center gap-1.5 px-4 text-[11px] font-bold uppercase tracking-[0.12em] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              NEW PROFILE
            </button>
          </div>
        )}
      </BentoCard>
    </div>
  );
}
