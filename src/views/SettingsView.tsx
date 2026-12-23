import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { api, formatError } from '../lib/tauri';
import { BentoCard } from '../components/BentoCard';
import { JavaRuntimeSelector } from '../components/JavaRuntimeSelector';
import { AccountBadge, PlayerAvatar } from '../components/AccountAvatar';
import { MicrosoftMark } from '../components/MicrosoftLoginModal';
import { TQQ_ACCENTS, type TqqAccentId } from '../App';
import { LAUNCHER_LOOKS, type LauncherLookId } from '../lib/looks';
import type {
  Account,
  DiscordRpcMode,
  DiscordRpcStatus,
  JavaInstallation,
  LauncherSettings,
} from '../types/launcher';

interface SettingsViewProps {
  accounts: Account[];
  settings: LauncherSettings;
  onAccountsChanged: () => void;
  onOpenMsLogin: () => void;
  onSaveSettings: (s: LauncherSettings) => Promise<void>;
  discordRpcStatus: DiscordRpcStatus | null;
  onDiscordRpcStatusChange: (status: DiscordRpcStatus) => void;
  onRefreshDiscordRpcStatus: () => void;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
  launcherLook: LauncherLookId;
  onSelectLauncherLook: (id: LauncherLookId) => void;
  tqqEnabled: boolean;
  tqqAccent: TqqAccentId;
  onToggleTqqMode: () => void;
  onSelectTqqAccent: (id: TqqAccentId) => void;
}

const RPC_MODES: Array<{ id: DiscordRpcMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'detailed', label: 'Detailed' },
];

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
  discordRpcStatus,
  onDiscordRpcStatusChange,
  onRefreshDiscordRpcStatus,
  onNotify,
  launcherLook,
  onSelectLauncherLook,
  tqqEnabled,
  tqqAccent,
  onToggleTqqMode,
  onSelectTqqAccent,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<LauncherSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const versionClicksRef = useRef<number[]>([]);

  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);
  const [javaScanning, setJavaScanning] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const [offlineName, setOfflineName] = useState('');
  const [refreshingSession, setRefreshingSession] = useState(false);
  const [rpcUpdating, setRpcUpdating] = useState(false);

  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      defaultRamMinMb: settings.defaultRamMinMb,
      defaultRamMaxMb: settings.defaultRamMaxMb,
      defaultJvmArgs: settings.defaultJvmArgs,
      maxConcurrentDownloads: settings.maxConcurrentDownloads,
      javaPathOverride: settings.javaPathOverride,
    }));
  }, [
    settings.defaultRamMinMb,
    settings.defaultRamMaxMb,
    settings.defaultJvmArgs,
    settings.maxConcurrentDownloads,
    settings.javaPathOverride,
  ]);

  useEffect(() => {
    setDraft((prev) =>
      prev.discordRpcEnabled === settings.discordRpcEnabled &&
      prev.discordRpcMode === settings.discordRpcMode
        ? prev
        : {
            ...prev,
            discordRpcEnabled: settings.discordRpcEnabled,
            discordRpcMode: settings.discordRpcMode,
          }
    );
  }, [settings.discordRpcEnabled, settings.discordRpcMode]);

  useEffect(() => {
    onRefreshDiscordRpcStatus();
  }, [onRefreshDiscordRpcStatus]);

  useEffect(() => {
    if (!discordRpcStatus) return;
    setDraft((prev) =>
      prev.discordRpcEnabled === discordRpcStatus.enabled &&
      prev.discordRpcMode === discordRpcStatus.mode
        ? prev
        : {
            ...prev,
            discordRpcEnabled: discordRpcStatus.enabled,
            discordRpcMode: discordRpcStatus.mode,
          }
    );
  }, [discordRpcStatus]);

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
      onNotify(formatError(err, 'Java scan failed'), 'error');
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
      onNotify('Settings saved');
    } catch (err) {
      onNotify(formatError(err, 'Save failed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    try {
      await api.downloadJavaRuntime(major);
      await scanJava();
      onNotify(`Java ${major} ready`);
    } catch (err) {
      onNotify(formatError(err, 'Failed'), 'error');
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
      onNotify(`Active: ${created.username}`);
    } catch (err) {
      onNotify(formatError(err, 'Invalid name'), 'error');
    }
  };

  const handleSetActiveAccount = async (accountId: string) => {
    try {
      await api.setActiveAccount(accountId);
      onAccountsChanged();
    } catch (err) {
      onNotify(formatError(err, 'Failed'), 'error');
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    try {
      await api.removeAccount(accountId);
      onAccountsChanged();
    } catch (err) {
      onNotify(formatError(err, 'Failed'), 'error');
    }
  };

  const handleRefreshActive = async () => {
    setRefreshingSession(true);
    try {
      const acc = await api.refreshActiveAccount();
      onAccountsChanged();
      onNotify(`Refreshed: ${acc.username}`);
    } catch (err) {
      onNotify(formatError(err, 'Failed'), 'error');
    } finally {
      setRefreshingSession(false);
    }
  };

  const activeAccount = accounts.find((a) => a.isActive) ?? null;
  const rpcMode: DiscordRpcMode = discordRpcStatus
    ? discordRpcStatus.mode
    : draft.discordRpcMode ?? (draft.discordRpcEnabled ? 'detailed' : 'off');
  const rpcEnabled = rpcMode !== 'off';

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-hidden">
      {/* Minimal Header Row */}
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-[18px] font-bold tracking-tight text-white">Settings</h1>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="bento-btn-accent inline-flex h-8 items-center gap-1.5 rounded-[10px] px-4 text-[12px] font-bold disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          Save
        </button>
      </div>

      {/* Balanced Full-Height 2-Column Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 gap-3 overflow-y-auto lg:overflow-hidden">
        {/* Left Column: Memory & JVM + Accounts */}
        <div className="flex min-h-0 flex-col gap-3">
          <BentoCard as="section" className="shrink-0 p-5 space-y-4">
            <h2 className="text-[13px] font-semibold tracking-tight text-zinc-200">
              Memory &amp; JVM
            </h2>

            <div className="grid grid-cols-2 gap-4 tabular-nums">
              <div>
                <div className="flex items-center justify-between text-[11.5px] font-medium mb-2">
                  <span className="text-zinc-500">Min RAM</span>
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
                <div className="flex items-center justify-between text-[11.5px] font-medium mb-2">
                  <span className="text-zinc-500">Max RAM</span>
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

            <div className="border-t border-white/[0.06] pt-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-zinc-400">JVM arguments</span>
                <div className="flex items-center gap-1">
                  {JVM_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, defaultJvmArgs: p.args }))}
                      className="rounded-[7px] bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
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
                className="w-full rounded-[12px] bg-white/[0.035] px-3 py-2 text-[11.5px] leading-relaxed text-zinc-200 focus:bg-white/[0.06] focus:outline-none resize-none tabular-nums transition-colors"
              />
            </div>
          </BentoCard>

          <BentoCard as="section" className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-5">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <h2 className="text-[13px] font-semibold tracking-tight text-zinc-200">
                Accounts
              </h2>
              <div className="flex items-center gap-1.5">
                {activeAccount?.accountType === 'Microsoft' && (
                  <button
                    type="button"
                    disabled={refreshingSession}
                    onClick={handleRefreshActive}
                    className="inline-flex h-7 items-center gap-1.5 rounded-[8px] bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${refreshingSession ? 'animate-spin' : ''}`}
                    />
                    Sync
                  </button>
                )}
                <button
                  id="settings-ms-login-btn"
                  type="button"
                  onClick={onOpenMsLogin}
                  className="bento-btn-accent inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[11px] font-bold cursor-pointer"
                >
                  <MicrosoftMark className="h-3 w-3 shrink-0" />
                  Microsoft
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto space-y-1.5 pr-0.5">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`flex items-center justify-between gap-2.5 rounded-[12px] px-3 py-2 transition-colors ${
                    acc.isActive ? 'bg-white/[0.08]' : 'bg-white/[0.03] hover:bg-white/[0.05]'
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
                        className="rounded-[7px] bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-medium text-zinc-200 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer"
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveAccount(acc.id)}
                      className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-white/[0.04] text-zinc-500 hover:bg-red-500/15 hover:text-[#f87171] transition-colors cursor-pointer"
                      aria-label="Remove account"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddOffline} className="flex shrink-0 items-center gap-2 pt-1">
              <input
                type="text"
                value={offlineName}
                onChange={(e) => setOfflineName(e.target.value)}
                placeholder="Offline username"
                className="h-8 flex-1 rounded-[10px] bg-white/[0.04] px-3 text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.07] focus:outline-none transition-colors"
              />
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1 rounded-[10px] bg-white/[0.06] px-3 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          </BentoCard>
        </div>

        {/* Right Column: Java Runtimes + Launcher */}
        <div className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto">
          <BentoCard as="section" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden p-5">
            <div className="flex shrink-0 items-center justify-between">
              <h2 className="text-[13px] font-semibold tracking-tight text-zinc-200">
                Java Runtimes
              </h2>
              <button
                type="button"
                onClick={scanJava}
                disabled={javaScanning}
                className="inline-flex h-7 items-center gap-1.5 rounded-[8px] bg-white/[0.04] px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
                aria-label="Rescan Java"
              >
                <RefreshCw className={`h-3 w-3 ${javaScanning ? 'animate-spin' : ''}`} />
                Scan
              </button>
            </div>

            <div className="shrink-0">
              <JavaRuntimeSelector
                value={draft.javaPathOverride}
                onChange={(nextPath) =>
                  setDraft((d) => ({ ...d, javaPathOverride: nextPath }))
                }
                runtimes={javaList}
                autoLabel="Auto (match Minecraft version)"
                onNotify={onNotify}
              />
            </div>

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
                    className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[11px] font-semibold transition-colors tabular-nums cursor-pointer ${
                      installed
                        ? 'bg-white/[0.1] text-white'
                        : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    {busy ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#fbbf24]" />
                    ) : installed ? (
                      <Check className="h-3 w-3 text-[#34d399]" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    Java {major}
                  </button>
                );
              })}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px] bg-white/[0.03] p-2.5 space-y-1">
              {javaList.length === 0 ? (
                <div className="flex h-full items-center justify-center text-[12px] font-medium text-zinc-500">
                  None detected
                </div>
              ) : (
                javaList.map((j) => {
                  const isSelected = draft.javaPathOverride === j.path;
                  return (
                    <button
                      key={j.path}
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({ ...d, javaPathOverride: j.path }))
                      }
                      className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[11.5px] tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white/[0.1] text-white'
                          : 'hover:bg-white/[0.04] text-zinc-200'
                      }`}
                    >
                      <span className="truncate" title={j.path}>
                        Java {j.majorVersion} · {j.vendor} ({j.versionString})
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {j.isManaged && (
                          <span className="rounded-full bg-white/[0.08] px-2 py-[1px] text-[9.5px] font-medium text-zinc-300">
                            Managed
                          </span>
                        )}
                        {isSelected && <Check className="h-3 w-3 text-[#34d399]" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </BentoCard>

          <BentoCard as="section" className="shrink-0 p-5 space-y-4">
            <h2 className="text-[13px] font-semibold tracking-tight text-zinc-200">
              Launcher
            </h2>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-zinc-300">
                  Launcher look
                </span>
                <span className="text-[10.5px] text-zinc-500">
                  Saves automatically
                </span>
              </div>
              <div
                id="settings-launcher-look"
                role="radiogroup"
                aria-label="Launcher look"
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                {LAUNCHER_LOOKS.map((look) => {
                  const active = launcherLook === look.id;
                  const swatchClass =
                    look.id === 'frosted'
                      ? 'rounded-[8px] border border-[#e2eeff]/30 bg-gradient-to-br from-[#2a3f59]/80 via-[#162232]/70 to-[#0d1520] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : look.id === 'classic'
                        ? 'rounded-[2px] border border-[#615c53] bg-[#1e1d19] shadow-[inset_1px_1px_0_rgba(255,255,255,0.16),inset_-1px_-1px_0_rgba(0,0,0,0.7)]'
                        : 'rounded-[6px] border border-white/15 bg-[#0c0c0f] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]';
                  return (
                    <button
                      key={look.id}
                      id={`settings-look-${look.id}`}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        if (look.id !== launcherLook) {
                          onSelectLauncherLook(look.id);
                        }
                      }}
                      className={`bento-inner flex flex-col items-start gap-2 p-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-white/45 bg-white/[0.08] text-white'
                          : 'text-zinc-300 hover:border-white/25 hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className={`relative h-8 w-full overflow-hidden ${swatchClass}`}>
                        <span
                          aria-hidden="true"
                          className={`absolute left-1.5 top-1.5 h-1.5 w-6 ${
                            look.id === 'classic' ? 'rounded-[1px] bg-[#e7e5e4]' : 'rounded-full bg-white/80'
                          }`}
                        />
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-1.5 right-1.5 h-3 w-8 ${
                            look.id === 'classic'
                              ? 'rounded-[1px] bg-[#e7e5e4]/90'
                              : look.id === 'frosted'
                                ? 'rounded-[4px] bg-[#e6eef8]/80'
                                : 'rounded-[3px] bg-white/85'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 w-full">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[11.5px] font-semibold text-zinc-100">
                            {look.name}
                          </span>
                          {active && <Check className="h-3 w-3 shrink-0 text-[#34d399]" />}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-zinc-500">
                          {look.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3.5">
              <label
                htmlFor="settings-threads"
                className="text-[12px] font-medium text-zinc-300"
              >
                Concurrent threads
              </label>
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] text-zinc-500 tabular-nums">2 – 32</span>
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
                  className="h-9 w-20 rounded-[10px] bg-white/[0.05] px-3 text-center text-[12.5px] font-semibold text-white tabular-nums focus:bg-white/[0.09] focus:outline-none transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3.5">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-zinc-300">
                  Discord Rich Presence
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-zinc-500">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      !rpcEnabled
                        ? 'bg-zinc-600'
                        : discordRpcStatus?.connected
                          ? 'bg-[#34d399]'
                          : 'bg-[#fbbf24]'
                    }`}
                  />
                  <span className="truncate">
                    {!rpcEnabled
                      ? 'Off'
                      : discordRpcStatus?.connected
                        ? `Connected · ${discordRpcStatus.presence}`
                        : discordRpcStatus?.presence &&
                            discordRpcStatus.presence !== 'Off'
                          ? `Waiting for Discord · ${discordRpcStatus.presence}`
                          : 'Waiting for Discord (local IPC)'}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-zinc-500/80">
                  Server IPs are never shared
                </div>
                {rpcEnabled && !discordRpcStatus?.connected && discordRpcStatus?.lastError && (
                  <div
                    className="mt-0.5 truncate text-[10px] text-amber-400/80"
                    title={discordRpcStatus.lastError}
                  >
                    {discordRpcStatus.lastError}
                  </div>
                )}
              </div>
              <div
                id="settings-discord-rpc-mode"
                role="radiogroup"
                aria-label="Discord Rich Presence privacy mode"
                className="bento-inner flex shrink-0 items-center gap-0.5 p-0.5"
              >
                {RPC_MODES.map((option) => {
                  const active = rpcMode === option.id;
                  return (
                    <button
                      key={option.id}
                      id={`settings-discord-rpc-${option.id}`}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={rpcUpdating}
                      onClick={async () => {
                        if (option.id === rpcMode) return;
                        const prevMode = rpcMode;
                        setRpcUpdating(true);
                        setDraft((d) => ({
                          ...d,
                          discordRpcMode: option.id,
                          discordRpcEnabled: option.id !== 'off',
                        }));
                        try {
                          const updated = await api.setDiscordRpcMode(option.id);
                          onDiscordRpcStatusChange(updated);
                          setDraft((d) => ({
                            ...d,
                            discordRpcMode: updated.mode,
                            discordRpcEnabled: updated.enabled,
                          }));
                          onNotify(`Discord RPC: ${option.label}`);
                        } catch (err) {
                          setDraft((d) => ({
                            ...d,
                            discordRpcMode: prevMode,
                            discordRpcEnabled: prevMode !== 'off',
                          }));
                          onNotify(
                            formatError(err, 'Failed to update Discord RPC'),
                            'error'
                          );
                        } finally {
                          setRpcUpdating(false);
                        }
                      }}
                      className={`rounded-[7px] px-2.5 py-1 text-[10.5px] font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                        active
                          ? 'bg-white/[0.14] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {tqqEnabled && (
              <div className="border-t border-white/[0.06] pt-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-zinc-200">
                    Quintuplets Mode
                  </span>
                  <button
                    type="button"
                    onClick={onToggleTqqMode}
                    className="rounded-[7px] bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-zinc-400 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
                  >
                    Disable
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {TQQ_ACCENTS.map((accent) => {
                    const active = tqqAccent === accent.id;
                    return (
                      <button
                        key={accent.id}
                        type="button"
                        onClick={() => onSelectTqqAccent(accent.id)}
                        className={`flex items-center justify-center gap-1.5 rounded-[9px] border px-1.5 py-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'border-white/35 bg-white/[0.1] text-white'
                            : 'border-white/[0.07] bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:bg-white/[0.06]'
                        }`}
                        title={`${accent.name} (${accent.hex})`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: accent.hex }}
                        />
                        <span className="truncate">{accent.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-3.5 tabular-nums">
              <div
                onClick={() => {
                  const now = Date.now();
                  const recent = versionClicksRef.current.filter((t) => now - t < 2000);
                  recent.push(now);
                  if (recent.length >= 5) {
                    versionClicksRef.current = [];
                    onToggleTqqMode();
                  } else {
                    versionClicksRef.current = recent;
                  }
                }}
                className="rounded-[12px] bg-white/[0.035] px-3.5 py-2.5 select-none"
              >
                <div className="text-[10.5px] font-medium text-zinc-500">Version</div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-white">
                  {appVersion ? `v${appVersion}` : '—'}
                </div>
              </div>
              <div className="rounded-[12px] bg-white/[0.035] px-3.5 py-2.5">
                <div className="text-[10.5px] font-medium text-zinc-500">Command palette</div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-white">Ctrl + K</div>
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
