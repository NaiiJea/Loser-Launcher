import { useEffect, useMemo, useState } from 'react';
import { X, Search, Loader2, Trash2, AlertTriangle } from 'lucide-react';
import { api } from '../lib/tauri';
import { expectedJavaMajorForInstance, getJavaMismatchHint } from '../lib/javaVersions';
import { JavaRuntimeSelector } from './JavaRuntimeSelector';
import type {
  CreateInstanceRequest,
  Instance,
  InstanceDiskUsage,
  JavaInstallation,
  LauncherSettings,
  LoaderVersionInfo,
  MinecraftVersionInfo,
  ModLoaderKind,
  UpdateInstanceRequest,
} from '../types/launcher';

interface InstanceModalProps {
  open: boolean;
  editing: Instance | null;
  defaults: LauncherSettings;
  onClose: () => void;
  onSave: (
    payload: CreateInstanceRequest | UpdateInstanceRequest,
    isEdit: boolean,
    options?: { installPerformancePreset?: boolean }
  ) => Promise<void>;
}

const LOADERS: Array<{ id: ModLoaderKind; label: string }> = [
  { id: 'Vanilla', label: 'VANILLA' },
  { id: 'Fabric', label: 'FABRIC' },
  { id: 'Ornithe', label: 'ORNITHE' },
];

const QUICK_VERSIONS = ['1.8.9', '1.20.4', '1.21.4', '1.21.11', '26.4.1'];

const JVM_PRESETS = [
  {
    label: 'G1GC',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC',
  },
  {
    label: 'ZGC',
    args: '-XX:+UseZGC -XX:+ZGenerational -XX:+DisableExplicitGC',
  },
  {
    label: '1.8.9',
    args: '-XX:+UseG1GC -Dsun.rmi.dgc.server.gcInterval=2147483646 -XX:+UnlockExperimentalVMOptions',
  },
];

function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function formatDiskBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function supportsPerformancePreset(mcVersion: string): boolean {
  const parts = mcVersion.split('.').map((n) => Number.parseInt(n, 10));
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  if (major >= 26) return true;
  return major === 1 && minor >= 16;
}

export function InstanceModal({
  open,
  editing,
  defaults,
  onClose,
  onSave,
}: InstanceModalProps) {
  const [name, setName] = useState('');
  const [mcVersion, setMcVersion] = useState('1.21.4');
  const [loader, setLoader] = useState<ModLoaderKind>('Fabric');
  const [loaderVersion, setLoaderVersion] = useState<string>('');
  const [ramMinMb, setRamMinMb] = useState(2048);
  const [ramMaxMb, setRamMaxMb] = useState(4096);
  const [jvmArgs, setJvmArgs] = useState('');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [javaPathOverride, setJavaPathOverride] = useState<string | null>(null);
  const [quickConnectServer, setQuickConnectServer] = useState('');
  const [performancePreset, setPerformancePreset] = useState(true);
  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);

  const [versions, setVersions] = useState<MinecraftVersionInfo[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [versionFilter, setVersionFilter] = useState<'release' | 'snapshot' | 'legacy'>('release');
  const [versionQuery, setVersionQuery] = useState('');

  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionInfo[]>([]);
  const [loadingLoaderVersions, setLoadingLoaderVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diskUsage, setDiskUsage] = useState<InstanceDiskUsage | null>(null);
  const [loadingDisk, setLoadingDisk] = useState(false);
  const [cleaningDisk, setCleaningDisk] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setError(null);
    if (editing) {
      setName(editing.name);
      setMcVersion(editing.mcVersion);
      setLoader(editing.loader);
      setLoaderVersion(editing.loaderVersion ?? '');
      setRamMinMb(editing.ramMinMb);
      setRamMaxMb(editing.ramMaxMb);
      setJvmArgs(editing.jvmArgs);
      setWidth(editing.width ? String(editing.width) : '');
      setHeight(editing.height ? String(editing.height) : '');
      setJavaPathOverride(editing.javaPathOverride ?? null);
      setQuickConnectServer(editing.quickConnectServer ?? '');
    } else {
      setName('');
      setMcVersion('1.21.4');
      setLoader('Fabric');
      setLoaderVersion('');
      setRamMinMb(defaults.defaultRamMinMb);
      setRamMaxMb(defaults.defaultRamMaxMb);
      setJvmArgs(defaults.defaultJvmArgs);
      setWidth('1280');
      setHeight('720');
      setJavaPathOverride(null);
      setQuickConnectServer('');
      setPerformancePreset(true);
    }
    setVersionQuery('');
    setDiskUsage(null);
    setCleanupMessage(null);
    setLoadingVersions(true);
    let cancelled = false;
    if (editing) {
      setLoadingDisk(true);
      api
        .instanceDiskCleanup(editing.id, false)
        .then((usage) => {
          if (!cancelled) setDiskUsage(usage);
        })
        .catch(() => {
          if (!cancelled) setDiskUsage(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingDisk(false);
        });
    } else {
      setLoadingDisk(false);
    }
    api
      .detectJavaInstallations()
      .then((list) => {
        if (!cancelled) setJavaList(list);
      })
      .catch(() => {
        if (!cancelled) setJavaList([]);
      });
    api
      .getMinecraftVersions()
      .then((list) => {
        if (!cancelled) setVersions(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setVersions([]);
          setError(err instanceof Error ? err.message : 'FAILED TO LOAD VERSIONS');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, editing, defaults]);

  useEffect(() => {
    if (!open || loader === 'Vanilla' || !mcVersion) {
      setLoaderVersions([]);
      setLoadingLoaderVersions(false);
      return undefined;
    }
    let cancelled = false;
    setLoadingLoaderVersions(true);
    api
      .getLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setLoaderVersions(list);
        setLoaderVersion((prev) => {
          if (list.length === 0) return '';
          if (prev && list.some((v) => v.version === prev)) return prev;
          const stable = list.find((v) => v.stable) ?? list[0];
          return stable.version;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoaderVersions([]);
          setLoaderVersion('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaderVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loader, mcVersion]);

  const filteredVersions = useMemo(() => {
    const q = versionQuery.trim().toLowerCase();
    return versions
      .filter((v) => {
        if (versionFilter === 'release' && v.versionType !== 'release') return false;
        if (versionFilter === 'snapshot' && v.versionType !== 'snapshot') return false;
        if (
          versionFilter === 'legacy' &&
          v.versionType !== 'old_beta' &&
          v.versionType !== 'old_alpha'
        ) {
          return false;
        }
        if (q && !v.id.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 60);
  }, [versions, versionFilter, versionQuery]);

  if (!open) return null;

  const handleSelectLoader = (next: ModLoaderKind) => {
    setLoader(next);
    if (next === 'Vanilla') {
      setLoaderVersion('');
      setPerformancePreset(false);
    } else if (next === 'Ornithe') {
      setPerformancePreset(false);
    }
  };

  const presetSupported = supportsPerformancePreset(mcVersion);
  const presetActive = !editing && performancePreset && loader === 'Fabric' && presetSupported;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError('NAME REQUIRED');
      return;
    }
    const parsedW = parsePositiveInt(width);
    const parsedH = parsePositiveInt(height);
    if ((width.trim() && parsedW === null) || (height.trim() && parsedH === null)) {
      setError('INVALID DIMENSIONS');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const common = {
        name: name.trim(),
        mcVersion,
        loader,
        loaderVersion: loader === 'Vanilla' ? null : loaderVersion || null,
        ramMinMb,
        ramMaxMb,
        jvmArgs: jvmArgs.trim(),
        width: parsedW,
        height: parsedH,
        javaPathOverride: javaPathOverride?.trim() || null,
        quickConnectServer: quickConnectServer.trim() || null,
      };
      if (editing) await onSave({ id: editing.id, ...common }, true);
      else await onSave(common, false, { installPerformancePreset: presetActive });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCleanDisk = async () => {
    if (!editing || cleaningDisk) return;
    setCleaningDisk(true);
    setCleanupMessage(null);
    setError(null);
    try {
      const updated = await api.instanceDiskCleanup(editing.id, true);
      setDiskUsage(updated);
      setCleanupMessage(
        updated.cleanedBytes > 0
          ? `Freed ${formatDiskBytes(updated.cleanedBytes)}`
          : 'Already clean'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCleaningDisk(false);
    }
  };

  const reclaimableBytes = diskUsage
    ? diskUsage.cacheBytes + diskUsage.logsBytes + diskUsage.crashReportsBytes
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="bento-popover flex max-h-[88vh] w-full max-w-[560px] flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.16em] text-zinc-100">
            {editing ? 'EDIT PROFILE' : 'NEW PROFILE'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[8px] p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-[12px] border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11px] font-medium uppercase text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5">
              NAME
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="DAILY 1.21.4"
              className="bento-input h-9 w-full px-3 text-[13px]"
              autoFocus
            />
          </div>

          <div>
            <span className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5">
              LOADER
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {LOADERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectLoader(item.id)}
                  className={`h-8 rounded-[10px] border font-mono-code text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
                    loader === item.id
                      ? 'bento-pill-accent'
                      : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {!editing && (
            <div className="bento-inner flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-zinc-100">
                  Recommended Performance
                </div>
                <div className="mt-0.5 text-[10.5px] text-zinc-400">
                  {presetSupported
                    ? 'Fabric · Sodium, Lithium, FerriteCore'
                    : 'Available for Minecraft 1.16+ (Fabric)'}
                </div>
              </div>
              <button
                id="instance-performance-preset-toggle"
                type="button"
                role="switch"
                aria-checked={presetActive}
                disabled={!presetSupported}
                onClick={() => {
                  const next = !performancePreset;
                  setPerformancePreset(next);
                  if (next && loader !== 'Fabric') {
                    setLoader('Fabric');
                  }
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 cursor-pointer ${
                  presetActive ? 'bg-[#34d399]' : 'bg-white/[0.12]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                    presetActive ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 tabular-nums">
                VERSION · <span className="text-white">{mcVersion}</span>
              </span>
              <div className="bento-inner flex items-center gap-0.5 p-0.5">
                {(['release', 'snapshot', 'legacy'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setVersionFilter(f)}
                    className={`rounded-[7px] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase cursor-pointer ${
                      versionFilter === f
                        ? 'bg-white/[0.12] text-white'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {f === 'release' ? 'REL' : f === 'snapshot' ? 'SNAP' : 'OLD'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {QUICK_VERSIONS.map((ver) => {
                const active = mcVersion === ver;
                return (
                  <button
                    key={ver}
                    type="button"
                    onClick={() => setMcVersion(ver)}
                    className={`h-8 rounded-[10px] border font-mono-code text-[10.5px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bento-pill-accent'
                        : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {ver}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={versionQuery}
                onChange={(e) => setVersionQuery(e.target.value)}
                placeholder="1.8.9 / 1.21.4"
                className="bento-input h-8 w-full pl-8 pr-3 font-mono-code text-[11px]"
              />
            </div>

            <div className="bento-inner max-h-[120px] overflow-y-auto p-1.5">
              {loadingVersions ? (
                <div className="flex items-center justify-center py-5">
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1">
                  {filteredVersions.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setMcVersion(v.id)}
                      className={`rounded-[7px] px-2 py-1 font-mono-code text-[11px] truncate transition-colors cursor-pointer ${
                        mcVersion === v.id
                          ? 'bento-btn-accent font-semibold'
                          : 'text-zinc-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {v.id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {loader !== 'Vanilla' && (
            <div>
              <label className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5">
                {loader.toUpperCase()} BUILD
              </label>
              <select
                value={loaderVersion}
                onChange={(e) => setLoaderVersion(e.target.value)}
                disabled={loadingLoaderVersions}
                className="bento-input h-8 w-full px-3 font-mono-code text-[11.5px]"
              >
                {loadingLoaderVersions && <option value="">LOADING</option>}
                {!loadingLoaderVersions && loaderVersions.length === 0 && (
                  <option value="">AUTO</option>
                )}
                {loaderVersions.map((lv) => (
                  <option key={lv.version} value={lv.version}>
                    {lv.version}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between font-mono-code text-[10.5px] mb-1.5">
                <span className="text-zinc-500">MIN RAM</span>
                <span className="text-zinc-200">{ramMinMb} MB</span>
              </div>
              <input
                type="range"
                min={512}
                max={16384}
                step={256}
                value={ramMinMb}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setRamMinMb(v);
                  if (v > ramMaxMb) setRamMaxMb(v);
                }}
                className="bento-slider w-full"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-[10.5px] font-medium mb-1.5 tabular-nums">
                <span className="text-zinc-500">MAX RAM</span>
                <span className="text-white">{ramMaxMb} MB</span>
              </div>
              <input
                type="range"
                min={512}
                max={16384}
                step={256}
                value={ramMaxMb}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setRamMaxMb(v);
                  if (v < ramMinMb) setRamMinMb(v);
                }}
                className="bento-slider w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              min={1}
              value={width}
              onChange={(e) => setWidth(e.target.value)}
              placeholder="WIDTH"
              className="bento-input h-8 px-3 font-mono-code text-[11px]"
            />
            <input
              type="number"
              min={1}
              value={height}
              onChange={(e) => setHeight(e.target.value)}
              placeholder="HEIGHT"
              className="bento-input h-8 px-3 font-mono-code text-[11px]"
            />
          </div>

          <div>
            <label className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5">
              QUICK-CONNECT SERVER
            </label>
            <input
              type="text"
              value={quickConnectServer}
              onChange={(e) => setQuickConnectServer(e.target.value)}
              placeholder="play.example.com or host:port (optional)"
              className="bento-input h-8 w-full px-3 font-mono-code text-[11px]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                JAVA RUNTIME
              </span>
              <span className="font-mono-code text-[9.5px] text-zinc-500 tabular-nums">
                Recommended: Java{' '}
                {expectedJavaMajorForInstance(mcVersion, loader, editing?.javaMajorOverride)}
              </span>
            </div>
            <JavaRuntimeSelector
              value={javaPathOverride}
              onChange={setJavaPathOverride}
              runtimes={javaList}
              autoLabel={
                defaults.javaPathOverride
                  ? 'Auto (use global override)'
                  : `Auto (Java ${expectedJavaMajorForInstance(mcVersion, loader, editing?.javaMajorOverride)})`
              }
              expectedMajor={expectedJavaMajorForInstance(mcVersion, loader, editing?.javaMajorOverride)}
              compact
            />
            {!javaPathOverride?.trim() &&
              (() => {
                const globalMismatch = getJavaMismatchHint(
                  {
                    id: editing?.id ?? 'draft',
                    name: name || 'Profile',
                    mcVersion,
                    loader,
                    loaderVersion: loaderVersion || null,
                    ramMinMb,
                    ramMaxMb,
                    jvmArgs,
                    gameDir: editing?.gameDir ?? '',
                    width: null,
                    height: null,
                    lastPlayed: null,
                    createdAt: '',
                    modCount: 0,
                    javaMajorOverride: editing?.javaMajorOverride ?? null,
                    javaPathOverride: null,
                  },
                  defaults.javaPathOverride,
                  javaList
                );
                if (!globalMismatch) return null;
                return (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] leading-tight text-[#fbbf24] tabular-nums">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span>
                      Global override uses Java {globalMismatch.selectedMajor} · MC {mcVersion}{' '}
                      expects Java {globalMismatch.expectedMajor}
                    </span>
                  </div>
                );
              })()}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                JVM ARGS
              </span>
              <div className="flex items-center gap-1">
                {JVM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setJvmArgs(p.args)}
                    className="bento-btn-ghost px-1.5 py-0.5 font-mono-code text-[9.5px] cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={2}
              value={jvmArgs}
              onChange={(e) => setJvmArgs(e.target.value)}
              className="bento-input w-full px-3 py-2 font-mono-code text-[11px] resize-none"
            />
          </div>

          {editing && (
            <div className="bento-inner flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <div className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  STORAGE &amp; CACHE
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-300 tabular-nums">
                  {loadingDisk ? (
                    'Calculating…'
                  ) : diskUsage ? (
                    <>
                      <span>{formatDiskBytes(diskUsage.totalBytes)} total</span>
                      <span className="text-zinc-500">
                        {' '}
                        · {formatDiskBytes(reclaimableBytes)} cache/logs
                      </span>
                      {cleanupMessage && (
                        <span className="text-[#34d399]"> · {cleanupMessage}</span>
                      )}
                    </>
                  ) : (
                    <span className="text-zinc-500">Unavailable</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={loadingDisk || cleaningDisk || !diskUsage || reclaimableBytes === 0}
                onClick={handleCleanDisk}
                className="bento-btn-ghost inline-flex h-8 shrink-0 items-center gap-1.5 px-3 font-mono-code text-[10px] font-semibold uppercase tracking-wider disabled:opacity-45 cursor-pointer"
              >
                {cleaningDisk ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                Clean Cache &amp; Logs
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="bento-btn-ghost px-4 py-2 font-mono-code text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
            >
              CANCEL
            </button>
            <button
              id="save-instance-btn"
              type="submit"
              disabled={saving}
              className="bento-btn-accent inline-flex items-center gap-1.5 px-4 py-2 text-[11.5px] font-bold uppercase tracking-[0.12em] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              SAVE
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
