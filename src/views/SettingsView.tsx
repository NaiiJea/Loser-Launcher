import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  RefreshCw,
  Loader2,
  Save,
  Trash2,
  Plus,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { BentoCard } from '../components/BentoCard';
import { AccountBadge, PlayerAvatar } from '../components/Sidebar';
import { MicrosoftMark } from '../components/MicrosoftLoginModal';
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
  const [appVersion, setAppVersion] = useState<string | null>(null);

  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);
  const [javaScanning, setJavaScanning] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const [offlineName, setOfflineName] = useState('');
  const [refreshingSession, setRefreshingSession] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    api
      .getAppVersion()
      .then((v) => {
        if (!cancelled) setAppVersion(v);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden">
      {/* Header Bento Tile */}
      <BentoCard className="flex shrink-0 items-center justify-between px-5 py-3">
        <h1 className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-white">
          SETTINGS
        </h1>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="bento-btn-accent inline-flex h-8 items-center gap-1.5 px-3.5 text-[11px] font-bold uppercase tracking-[0.12em] disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          SAVE
        </button>
      </BentoCard>

      {/* Balanced Full-Height 2-Column Bento Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 gap-3 overflow-y-auto lg:overflow-hidden">
        {/* Left Column: MEMORY & JVM + ACCOUNTS */}
        <div className="flex min-h-0 flex-col gap-3">
          <BentoCard as="section" className="shrink-0 p-5 space-y-4">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
              MEMORY &amp; JVM
            </div>

            <div className="grid grid-cols-2 gap-4 tabular-nums">
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-medium mb-2">
                  <span className="text-zinc-500">MIN</span>
                  <span className="text-zinc-200">{draft.defaultRamMinMb} MB</span>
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
                  className="bento-slider w-full"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-medium mb-2">
                  <span className="text-zinc-500">MAX</span>
                  <span className="text-white">{draft.defaultRamMaxMb} MB</span>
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
                  className="bento-slider w-full"
                />
              </div>
            </div>

            <div className="border-t border-white/[0.08] pt-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                  JVM ARGS
                </span>
                <div className="flex items-center gap-1">
                  {JVM_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, defaultJvmArgs: p.args }))}
                      className="bento-btn-ghost px-2 py-0.5 text-[9.5px] font-semibold cursor-pointer"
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
                className="bento-input w-full px-3 py-2 text-[11px] leading-relaxed resize-none tabular-nums"
              />
            </div>
          </BentoCard>

          <BentoCard as="section" className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-5">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                ACCOUNTS
              </span>
              <div className="flex items-center gap-1.5">
                {activeAccount?.accountType === 'Microsoft' && (
                  <button
                    type="button"
                    disabled={refreshingSession}
                    onClick={handleRefreshActive}
                    className="bento-btn-ghost inline-flex h-7 items-center gap-1 px-2 text-[9.5px] font-semibold uppercase tracking-wider cursor-pointer"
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
                  className="bento-btn-accent inline-flex h-7 items-center gap-1.5 px-2.5 text-[9.5px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  <MicrosoftMark className="h-3 w-3 shrink-0" />
                  MICROSOFT
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`flex items-center justify-between gap-2.5 px-2.5 py-2 ${
                    acc.isActive ? 'bento-inner-active' : 'bento-inner'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlayerAvatar username={acc.username} size={26} />
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-white leading-tight">
                        {acc.username}
                      </div>
                      <div className="mt-0.5">
                        <AccountBadge accountType={acc.accountType} />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {acc.isActive ? (
                      <Check className="h-3.5 w-3.5 text-white mr-1" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetActiveAccount(acc.id)}
                        className="bento-btn-ghost px-2 py-0.5 text-[9.5px] font-semibold uppercase cursor-pointer"
                      >
                        USE
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveAccount(acc.id)}
                      className="bento-btn-ghost flex h-6 w-6 items-center justify-center text-zinc-500 hover:border-[#f87171]/40 hover:text-[#f87171] cursor-pointer"
                      aria-label="Remove account"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddOffline} className="flex shrink-0 items-center gap-1.5 pt-1">
              <input
                type="text"
                value={offlineName}
                onChange={(e) => setOfflineName(e.target.value)}
                placeholder="USERNAME"
                className="bento-input h-8 flex-1 px-3 text-[11px]"
              />
              <button
                type="submit"
                className="bento-btn-ghost inline-flex h-8 items-center gap-1 px-3 text-[10px] font-semibold uppercase tracking-wider cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                ADD
              </button>
            </form>
          </BentoCard>
        </div>

        {/* Right Column: JAVA RUNTIMES + DOWNLOADS & LAUNCHER */}
        <div className="flex min-h-0 flex-col gap-3">
          <BentoCard as="section" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden p-5">
            <div className="flex shrink-0 items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                JAVA RUNTIMES
              </span>
              <div className="bento-inner flex items-center gap-0.5 p-0.5">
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
                    className={`rounded-[8px] px-2.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                      javaMode === m ? 'bento-btn-accent' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {javaMode === 'manual' ? (
              <input
                type="text"
                value={draft.javaPathOverride ?? ''}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, javaPathOverride: e.target.value }))
                }
                placeholder="/path/to/bin/java"
                className="bento-input h-9 w-full shrink-0 px-3 text-[11.5px]"
              />
            ) : (
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {TEMURIN_MAJORS.map((major) => {
                    const installed = javaList.some((j) => j.majorVersion === major);
                    const busy = downloadingJava === major;
                    return (
                      <button
                        key={major}
                        type="button"
                        disabled={busy}
                        onClick={() => handleDownloadJava(major)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[10px] font-semibold uppercase tracking-wider transition-colors tabular-nums cursor-pointer ${
                          installed
                            ? 'bento-pill-accent'
                            : 'border-white/[0.09] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        {busy ? (
                          <Loader2 className="h-3 w-3 animate-spin text-[#fbbf24]" />
                        ) : installed ? (
                          <Check className="h-3 w-3 text-[#34d399]" />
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
                    className="bento-btn-ghost ml-auto flex h-8 w-8 items-center justify-center cursor-pointer"
                    aria-label="Rescan Java"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${javaScanning ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="bento-inner min-h-0 flex-1 overflow-y-auto space-y-1.5 p-2.5">
                  {javaList.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                      NONE DETECTED
                    </div>
                  ) : (
                    javaList.map((j) => (
                      <div
                        key={j.path}
                        className="flex items-center justify-between gap-2 rounded-[8px] px-2 py-1 text-[11px] tabular-nums hover:bg-white/[0.03]"
                      >
                        <span className="truncate text-zinc-200" title={j.path}>
                          J{j.majorVersion} · {j.vendor} ({j.versionString})
                        </span>
                        {j.isManaged && (
                          <span className="shrink-0 rounded-[5px] bg-white/[0.08] px-1.5 py-[1px] text-[8.5px] font-semibold uppercase text-zinc-300">
                            MANAGED
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </BentoCard>

          <BentoCard as="section" className="shrink-0 p-5 space-y-3.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
              DOWNLOADS &amp; LAUNCHER
            </div>

            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="settings-threads"
                className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-300"
              >
                CONCURRENT THREADS
              </label>
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] text-zinc-500 tabular-nums">2 – 32</span>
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
                  className="bento-input h-8 w-20 px-2.5 text-center text-[11.5px] font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3.5 tabular-nums">
              <div className="bento-inner px-3 py-2">
                <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                  VERSION
                </div>
                <div className="mt-0.5 text-[12px] font-semibold text-white">
                  {appVersion ? `v${appVersion}` : '—'}
                </div>
              </div>
              <div className="bento-inner px-3 py-2">
                <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                  COMMAND PALETTE
                </div>
                <div className="mt-0.5 text-[12px] font-semibold text-white">CTRL + K</div>
              </div>
            </div>

            <div className="border-t border-white/[0.06] pt-3 space-y-2">
              <p className="text-[11px] leading-relaxed text-[rgba(255,255,255,0.38)]">
                NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
              </p>
              <div className="flex items-center gap-3 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                {[
                  { label: 'GITHUB', url: 'https://github.com/NaiiJea/Loser-Launcher' },
                  {
                    label: 'PRIVACY',
                    url: 'https://github.com/NaiiJea/Loser-Launcher/blob/main/PRIVACY.md',
                  },
                  {
                    label: 'SECURITY',
                    url: 'https://github.com/NaiiJea/Loser-Launcher/blob/main/SECURITY.md',
                  },
                ].map((link) => (
                  <button
                    key={link.label}
                    type="button"
                    onClick={() => {
                      api.openExternalUrl(link.url).catch(() => {
                        onNotify('FAILED TO OPEN LINK', 'error');
                      });
                    }}
                    className="transition-colors hover:text-zinc-200 cursor-pointer"
                  >
                    {link.label}
                  </button>
                ))}
              </div>
            </div>
          </BentoCard>
        </div>
      </div>
    </div>
  );
}
