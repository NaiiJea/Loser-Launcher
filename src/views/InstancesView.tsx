import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Play,
  SlidersHorizontal,
  FolderOpen,
  Trash2,
} from 'lucide-react';
import { api, formatPlaytime } from '../lib/tauri';
import { PackIcon } from '../components/PackIcon';
import { getVersionThumbnail } from '../lib/versionThumbnails';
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

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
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
    <div className="flex h-full w-full px-0 py-4 lg:py-5">
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              PROFILES
            </h1>
            <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[10px] text-zinc-400">
              {instances.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="SEARCH"
                className="glass-input h-8 w-[180px] rounded-lg pl-8 pr-2.5 font-mono-code text-[11px] tracking-wider"
              />
            </div>
            <button
              id="instances-new-btn"
              type="button"
              onClick={onNew}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg accent-btn px-3 font-display text-[11px] font-bold uppercase tracking-[0.1em] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              NEW
            </button>
          </div>
        </div>

        {/* Profile Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-500">
              NO PROFILES
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filtered.map((inst) => {
                const isSelected = inst.id === selectedInstance?.id;
                const confirming = confirmDeleteId === inst.id;
                const pt = formatPlaytime(inst.totalPlaytimeSecs);
                const thumb = getVersionThumbnail(inst.mcVersion);
                return (
                  <div
                    key={inst.id}
                    onClick={() => onSelect(inst.id)}
                    className={`flex flex-col justify-between rounded-xl border overflow-hidden cursor-pointer transition-all ${
                      isSelected ? 'll-card-active' : 'll-card hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="relative h-20 w-full overflow-hidden border-b border-white/[0.07] bg-black">
                      <img
                        src={thumb.src}
                        alt={inst.mcVersion}
                        className="h-full w-full object-cover object-center opacity-90"
                      />
                      <div
                        className="absolute inset-0"
                        style={{
                          background:
                            'linear-gradient(180deg, rgba(6,6,8,0.06) 0%, rgba(6,6,8,0.50) 64%, rgba(6,6,8,0.92) 100%)',
                        }}
                      />

                      <div className="absolute right-2.5 top-2 flex items-center gap-1.5">
                        {inst.signaturePackId && (
                          <div className="flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.16] bg-black/75 backdrop-blur-sm">
                            <PackIcon packId={inst.signaturePackId} size={18} />
                          </div>
                        )}
                        {isSelected && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--ll-accent)] ring-2 ring-black/60" />
                        )}
                      </div>

                      <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between gap-2">
                        <h2 className="font-display text-[14.5px] font-bold text-white truncate drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                          {inst.name}
                        </h2>
                        <span className="shrink-0 rounded bg-black/75 border border-white/[0.1] px-1.5 py-[1px] font-mono-code text-[9.5px] font-semibold uppercase text-zinc-200">
                          {pt}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3 p-3.5 pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider">
                        <span className="rounded bg-white/[0.08] px-2 py-0.5 text-zinc-100">
                          {inst.mcVersion}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 ${
                            inst.loader !== 'Vanilla'
                              ? 'accent-tint-soft'
                              : 'bg-white/[0.06] text-zinc-400'
                          }`}
                        >
                          {inst.loader}
                        </span>
                        <span className="rounded bg-white/[0.05] px-2 py-0.5 text-zinc-400">
                          {formatGb(inst.ramMaxMb)}
                        </span>
                      </div>

                      <div
                        className="flex items-center gap-1.5 border-t border-white/[0.07] pt-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onLaunch(inst.id)}
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg accent-btn px-3 font-display text-[11px] font-bold uppercase tracking-[0.12em] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          PLAY
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFolder(inst.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100 transition-colors cursor-pointer"
                          title="Folder"
                          aria-label="Open folder"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(inst)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100 transition-colors cursor-pointer"
                          title="Settings"
                          aria-label="Edit profile"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        {confirming ? (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDelete(inst);
                            }}
                            className="h-8 rounded-lg bg-[#EF4444] px-2.5 font-mono-code text-[10px] font-bold uppercase text-white hover:bg-red-600 cursor-pointer"
                          >
                            DEL
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(inst.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-zinc-500 hover:border-[#EF4444]/40 hover:text-[#EF4444] transition-colors cursor-pointer"
                            title="Delete"
                            aria-label="Delete profile"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Profile Mods Drawer */}
        {selectedInstance && (
          <div className="flex h-[205px] shrink-0 flex-col border-t border-white/[0.08] bg-black/30">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="truncate font-display text-[11.5px] font-bold uppercase tracking-[0.12em] text-zinc-200 max-w-[200px]">
                  {selectedInstance.name}
                </span>
                <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-400">
                  MODS ({mods.length})
                </span>
              </div>

              <button
                type="button"
                onClick={() => onOpenFolder(selectedInstance.id)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.09] px-2.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.07] cursor-pointer"
              >
                <FolderOpen className="h-3 w-3" />
                FOLDER
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2.5">
              {loadingMods ? (
                <div className="flex h-full items-center justify-center font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  LOADING...
                </div>
              ) : mods.length === 0 ? (
                <div className="flex h-full items-center justify-center font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  NO MODS
                </div>
              ) : (
                <div className="space-y-1">
                  {mods.map((mod) => (
                    <div
                      key={mod.fileName}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-black/30 px-3 py-1.5"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            mod.enabled ? 'bg-[#10B981]' : 'bg-zinc-600'
                          }`}
                        />
                        <span
                          className={`truncate font-mono-code text-[11px] ${
                            mod.enabled ? 'text-zinc-200' : 'text-zinc-500 line-through'
                          }`}
                        >
                          {mod.displayName || mod.fileName}
                        </span>
                        <span className="shrink-0 font-mono-code text-[9.5px] text-zinc-500">
                          {formatBytes(mod.sizeBytes)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleMod(mod)}
                          className={`rounded border px-2 py-0.5 font-mono-code text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                            mod.enabled
                              ? 'accent-tint-soft border-transparent'
                              : 'border-white/[0.1] text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {mod.enabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMod(mod.fileName)}
                          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.08] text-zinc-500 hover:border-[#EF4444]/40 hover:text-[#EF4444] cursor-pointer"
                          aria-label="Delete mod"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
