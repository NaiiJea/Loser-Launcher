import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  RefreshCw,
  Loader2,
  Save,
  LogIn,
  Trash2,
  Plus,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { AccountBadge, PlayerAvatar } from '../components/Sidebar';
import type {
  Account,
  JavaInstallation,
  LauncherSettings,
} from '../types/launcher';

interface SettingsViewProps {
  accounts: Account[];
  settings: LauncherSettings;
  onAccountsChanged: () => void;
  onOpenMsLogin: () => void;
  onSaveSettings: (s: LauncherSettings) => Promise<void>;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

const TEMURIN_MAJORS = [8, 17, 21, 25];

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

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
}

export function SettingsView({
  accounts,
  settings,
  onAccountsChanged,
  onOpenMsLogin,
  onSaveSettings,
  onNotify,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<LauncherSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);
  const [javaScanning, setJavaScanning] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const [offlineName, setOfflineName] = useState('');
  const [refreshingSession, setRefreshingSession] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const scanJava = useCallback(async () => {
    setJavaScanning(true);
    try {
      setJavaList(await api.detectJavaInstallations());
    } catch (err) {
      setJavaList([]);
      onNotify(err instanceof Error ? err.message : 'JAVA SCAN FAILED', 'error');
    } finally {
      setJavaScanning(false);
    }
  }, [onNotify]);

  useEffect(() => {
    scanJava();
  }, [scanJava]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      onNotify('SAVED');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SAVE FAILED', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    try {
      await api.downloadJavaRuntime(major);
      await scanJava();
      onNotify(`JAVA ${major} READY`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    } finally {
      setDownloadingJava(null);
    }
  };

  const handleAddOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createOfflineAccount(offlineName);
      setOfflineName('');
      onAccountsChanged();
      onNotify(`ACTIVE: ${created.username}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'INVALID NAME', 'error');
    }
  };

  const handleSetActiveAccount = async (accountId: string) => {
    try {
      await api.setActiveAccount(accountId);
      onAccountsChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    try {
      await api.removeAccount(accountId);
      onAccountsChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleRefreshActive = async () => {
    setRefreshingSession(true);
    try {
      const acc = await api.refreshActiveAccount();
      onAccountsChanged();
      onNotify(`REFRESHED: ${acc.username}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    } finally {
      setRefreshingSession(false);
    }
  };

  const activeAccount = accounts.find((a) => a.isActive) ?? null;
  const javaMode = draft.javaPathOverride !== null ? 'manual' : 'auto';

  return (
    <div className="flex h-full w-full px-0 py-4 lg:py-5">
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
            SETTINGS
          </h1>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="accent-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 font-display text-[11px] font-bold uppercase tracking-[0.12em] disabled:opacity-60 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            SAVE
          </button>
        </div>

        {/* Two-Column Core Settings Body */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left Column: Memory, Default JVM Args, Downloads */}
            <div className="space-y-5">
              <section className="ll-card rounded-xl p-4 space-y-3">
                <div className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                  MEMORY
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between font-mono-code text-[10.5px] mb-1.5">
                      <span className="text-zinc-500">MIN</span>
                      <span className="text-zinc-200">{formatGb(draft.defaultRamMinMb)}</span>
                    </div>
                    <input
                      type="range"
                      min={512}
                      max={16384}
                      step={256}
                      value={draft.defaultRamMinMb}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDraft((d) => ({
                          ...d,
                          defaultRamMinMb: v,
                          defaultRamMaxMb: Math.max(v, d.defaultRamMaxMb),
                        }));
                      }}
                      className="client-slider w-full"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between font-mono-code text-[10.5px] mb-1.5">
                      <span className="text-zinc-500">MAX</span>
                      <span className="text-[var(--ll-accent)]">
                        {formatGb(draft.defaultRamMaxMb)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={512}
                      max={16384}
                      step={256}
                      value={draft.defaultRamMaxMb}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDraft((d) => ({
                          ...d,
                          defaultRamMaxMb: v,
                          defaultRamMinMb: Math.min(v, d.defaultRamMinMb),
                        }));
                      }}
                      className="client-slider w-full"
                    />
                  </div>
                </div>
              </section>

              <section className="ll-card rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    JVM ARGS
                  </span>
                  <div className="flex items-center gap-1">
                    {JVM_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, defaultJvmArgs: p.args }))}
                        className="rounded border border-white/[0.08] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={draft.defaultJvmArgs}
                  onChange={(e) => setDraft((d) => ({ ...d, defaultJvmArgs: e.target.value }))}
                  className="glass-input w-full rounded-lg px-3 py-2 font-mono-code text-[11px] leading-relaxed resize-none"
                />
              </section>

              <section className="ll-card rounded-xl p-4 space-y-2">
                <label
                  htmlFor="settings-threads"
                  className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400"
                >
                  CONCURRENT DOWNLOADS
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="settings-threads"
                    type="number"
                    min={2}
                    max={32}
                    value={draft.maxConcurrentDownloads}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        maxConcurrentDownloads: Math.max(
                          2,
                          Math.min(32, Number(e.target.value) || 8)
                        ),
                      }))
                    }
                    className="glass-input h-8 w-24 rounded-lg px-2.5 font-mono-code text-[11.5px]"
                  />
                  <span className="font-mono-code text-[10px] text-zinc-500">2 – 32 threads</span>
                </div>
              </section>
            </div>

            {/* Right Column: Accounts & Java Runtime */}
            <div className="space-y-5">
              <section className="ll-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    ACCOUNTS
                  </span>
                  <div className="flex items-center gap-1.5">
                    {activeAccount?.accountType === 'Microsoft' && (
                      <button
                        type="button"
                        disabled={refreshingSession}
                        onClick={handleRefreshActive}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.09] px-2 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${refreshingSession ? 'animate-spin' : ''}`}
                        />
                        SYNC
                      </button>
                    )}
                    <button
                      id="settings-ms-login-btn"
                      type="button"
                      onClick={onOpenMsLogin}
                      className="accent-btn inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 font-mono-code text-[9.5px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      <LogIn className="h-3 w-3" />
                      MICROSOFT
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
                  {accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className={`flex items-center justify-between gap-2.5 rounded-lg border px-2.5 py-2 ${
                        acc.isActive ? 'll-card-active' : 'border-white/[0.06] bg-black/35'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar username={acc.username} size={26} />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-medium text-zinc-100 leading-tight">
                            {acc.username}
                          </div>
                          <div className="mt-0.5">
                            <AccountBadge accountType={acc.accountType} />
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {acc.isActive ? (
                          <Check className="h-3.5 w-3.5 text-[var(--ll-accent)] mr-1" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetActiveAccount(acc.id)}
                            className="rounded border border-white/[0.09] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                          >
                            USE
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveAccount(acc.id)}
                          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.07] text-zinc-500 hover:border-[#EF4444]/40 hover:text-[#EF4444] cursor-pointer"
                          aria-label="Remove account"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddOffline} className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={offlineName}
                    onChange={(e) => setOfflineName(e.target.value)}
                    placeholder="OFFLINE USERNAME"
                    className="glass-input h-8 flex-1 rounded-lg px-2.5 font-mono-code text-[11px]"
                  />
                  <button
                    type="submit"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.06] px-2.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-200 hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    ADD
                  </button>
                </form>
              </section>

              <section className="ll-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    JAVA
                  </span>
                  <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-black/40 p-0.5">
                    {(['auto', 'manual'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            javaPathOverride: m === 'auto' ? null : (d.javaPathOverride ?? ''),
                          }))
                        }
                        className={`rounded px-2.5 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                          javaMode === m ? 'accent-btn' : 'text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {javaMode === 'manual' ? (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={draft.javaPathOverride ?? ''}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, javaPathOverride: e.target.value }))
                      }
                      placeholder="/path/to/bin/java"
                      className="glass-input h-8 w-full rounded-lg px-3 font-mono-code text-[11.5px]"
                    />
                    <p className="font-mono-code text-[10px] text-zinc-500">
                      Click SAVE to persist the custom Java executable path.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {TEMURIN_MAJORS.map((major) => {
                        const installed = javaList.some((j) => j.majorVersion === major);
                        const busy = downloadingJava === major;
                        return (
                          <button
                            key={major}
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownloadJava(major)}
                            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                              installed
                                ? 'border-[#10B981]/35 bg-[#10B981]/12 text-[#10B981]'
                                : 'border-white/[0.09] text-zinc-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            {busy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : installed ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            J{major}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={scanJava}
                        disabled={javaScanning}
                        className="ml-auto flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
                        aria-label="Rescan Java"
                      >
                        <RefreshCw className={`h-3 w-3 ${javaScanning ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    {javaList.length > 0 && (
                      <div className="max-h-[110px] overflow-y-auto space-y-1 rounded-lg border border-white/[0.06] bg-black/30 p-2">
                        {javaList.map((j) => (
                          <div
                            key={j.path}
                            className="flex items-center justify-between gap-2 font-mono-code text-[10px]"
                          >
                            <span className="truncate text-zinc-300" title={j.path}>
                              J{j.majorVersion} • {j.vendor} ({j.versionString})
                            </span>
                            {j.isManaged && (
                              <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-[1px] text-[8.5px] uppercase text-zinc-400">
                                MANAGED
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
