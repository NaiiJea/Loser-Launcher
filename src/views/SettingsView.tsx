import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  RefreshCw,
  Loader2,
  Save,
  LogIn,
  Trash2,
  Upload,
  Plus,
} from 'lucide-react';
import { api, isTauriRuntime, resolveBackgroundSrc } from '../lib/tauri';
import { presetClassName } from '../components/BackgroundLayer';
import { getVersion } from '@tauri-apps/api/app';
import type { UpdateInfo } from '../lib/updater';
import { AccountBadge, PlayerAvatar } from '../components/Sidebar';
import type {
  Account,
  BackgroundPreset,
  ColorTheme,
  JavaInstallation,
  LauncherSettings,
  UiStyle,
} from '../types/launcher';

interface SettingsViewProps {
  accounts: Account[];
  settings: LauncherSettings;
  onPatchSettings: (patch: Partial<LauncherSettings>) => void;
  onAccountsChanged: () => void;
  onOpenMsLogin: () => void;
  onSaveSettings: (s: LauncherSettings) => Promise<void>;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
  updateInfo: UpdateInfo | null;
  onCheckUpdates: () => Promise<UpdateInfo | null>;
}

const TEMURIN_MAJORS = [8, 17, 21, 25];

const COLOR_THEMES: Array<{ id: ColorTheme; label: string; swatch: string }> = [
  { id: 'ice', label: 'ICE', swatch: '#38BDF8' },
  { id: 'emerald', label: 'EMERALD', swatch: '#10B981' },
  { id: 'crimson', label: 'CRIMSON', swatch: '#EF4444' },
  { id: 'amber', label: 'AMBER', swatch: '#F59E0B' },
  { id: 'mono', label: 'MONO', swatch: '#F4F4F5' },
];

const BG_PRESETS: Array<{ id: BackgroundPreset; label: string }> = [
  { id: 'void', label: 'VOID' },
  { id: 'deep-freeze', label: 'DEEP FREEZE' },
  { id: 'nether', label: 'NETHER' },
  { id: 'end', label: 'END' },
  { id: 'voxel-grid', label: 'VOXEL GRID' },
  { id: 'custom', label: 'CUSTOM' },
];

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
  onPatchSettings,
  onAccountsChanged,
  onOpenMsLogin,
  onSaveSettings,
  onNotify,
  updateInfo,
  onCheckUpdates,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<LauncherSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState('0.1.0');
  const [updateStatus, setUpdateStatus] = useState('');
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  useEffect(() => { if (isTauriRuntime()) getVersion().then(setVersion).catch(() => {}); }, []);

  const [javaPref, setJavaPref] = useState<{ mode: 'auto' | 'manual'; manualPath: string }>(() => {
    const saved = api.getJavaOverride();
    if (settings.customJavaPath) {
      return { mode: 'manual', manualPath: settings.customJavaPath };
    }
    return saved;
  });
  const [javaList, setJavaList] = useState<JavaInstallation[]>([]);
  const [javaScanning, setJavaScanning] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const [offlineName, setOfflineName] = useState('');
  const [refreshingSession, setRefreshingSession] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!dirtyRef.current) {
      setDraft(settings);
    }
  }, [settings]);

  useEffect(() => {
    if (settings.customJavaPath) {
      setJavaPref({ mode: 'manual', manualPath: settings.customJavaPath });
    }
  }, [settings.customJavaPath]);

  const applyImmediatePatch = (patch: Partial<LauncherSettings>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      onPatchSettings(next);
      return next;
    });
  };

  const scanJava = async () => {
    setJavaScanning(true);
    try {
      setJavaList(await api.detectJavaInstallations());
    } finally {
      setJavaScanning(false);
    }
  };

  useEffect(() => {
    scanJava();
  }, []);

  const updateJavaPref = (next: { mode: 'auto' | 'manual'; manualPath: string }) => {
    setJavaPref(next);
    api.setJavaOverride(next);
    const customJavaPath = next.mode === 'manual' ? next.manualPath.trim() || null : null;
    dirtyRef.current = true;
    setDraft((d) => ({ ...d, customJavaPath }));
    if (next.mode === 'auto') {
      applyImmediatePatch({ customJavaPath: null });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const toSave: LauncherSettings = {
        ...draft,
        customJavaPath: javaPref.mode === 'manual' ? javaPref.manualPath.trim() || null : null,
      };
      await onSaveSettings(toSave);
      dirtyRef.current = false;
      onNotify('SAVED');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SAVE FAILED', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePickCustomImage = async () => {
    if (isTauriRuntime()) {
      try {
        const nativePath = await api.pickBackgroundImage();
        if (nativePath) {
          applyImmediatePatch({ backgroundPreset: 'custom', customBackgroundPath: nativePath });
          onNotify('BACKGROUND SET');
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'PICK FAILED', 'error');
      }
      return;
    }
    // Browser preview fallback: open hidden file input
    fileInputRef.current?.click();
  };

  const handleBrowserFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        applyImmediatePatch({ backgroundPreset: 'custom', customBackgroundPath: reader.result });
        onNotify('BACKGROUND SET');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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
  const customPreviewSrc = resolveBackgroundSrc(draft.customBackgroundPath);

  return (
    <div className="flex h-full w-full items-center justify-center p-5 lg:p-7">
      <div className="glass-panel flex h-full w-full max-w-[1060px] flex-col rounded-2xl overflow-hidden">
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

        {/* Two-Column Body */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="ll-card rounded-xl p-4 lg:col-span-2 flex items-center justify-between">
              <div><div className="font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">VERSION</div><div className="mt-1 font-mono-code text-xs text-zinc-200">v{version}</div></div>
              <div className="flex items-center gap-3"><span className="font-mono-code text-[9px] text-zinc-500">{updateStatus}</span><button type="button" disabled={checkingUpdates} onClick={async () => { setCheckingUpdates(true); const found = await onCheckUpdates(); setUpdateStatus(found ? 'UPDATE AVAILABLE' : 'UP TO DATE'); setCheckingUpdates(false); }} className="rounded-md border border-white/10 px-2.5 py-1.5 font-mono-code text-[9px] font-semibold tracking-wider text-zinc-300 hover:bg-white/[0.06] disabled:opacity-50">CHECK UPDATES</button></div>
              {updateInfo && <span className="sr-only">v{updateInfo.version} available</span>}
            </section>
            {/* Left Column: Appearance + Memory */}
            <div className="space-y-5">
              {/* APPEARANCE */}
              <section className="ll-card rounded-xl p-4 space-y-4">
                <div className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                  APPEARANCE
                </div>

                {/* UI Style Toggle */}
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                    UI STYLE
                  </span>
                  <div className="flex items-center gap-0.5 rounded-md border border-white/[0.09] bg-black/45 p-0.5">
                    {(['modern', 'pixel'] as UiStyle[]).map((style) => {
                      const active = draft.uiStyle === style;
                      return (
                        <button
                          key={style}
                          id={`settings-style-${style}`}
                          type="button"
                          onClick={() => applyImmediatePatch({ uiStyle: style })}
                          className={`rounded px-3 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                            active
                              ? 'accent-btn'
                              : 'text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {style}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Theme Swatch Pills */}
                <div className="space-y-2">
                  <span className="block font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                    COLOR THEME
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COLOR_THEMES.map((theme) => {
                      const active = draft.colorTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          id={`settings-theme-${theme.id}`}
                          type="button"
                          onClick={() => applyImmediatePatch({ colorTheme: theme.id })}
                          className={`inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 font-mono-code text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--ll-accent)] bg-white/[0.09] text-white'
                              : 'border-white/[0.08] bg-black/35 text-zinc-400 hover:border-white/[0.18] hover:text-zinc-100'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/40"
                            style={{ backgroundColor: theme.swatch }}
                          />
                          {theme.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Background 3x2 Preview Tiles */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                      BACKGROUND
                    </span>
                    <button
                      type="button"
                      onClick={handlePickCustomImage}
                      className="inline-flex items-center gap-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-[var(--ll-accent)] hover:opacity-80 cursor-pointer"
                    >
                      <Upload className="h-3 w-3" />
                      IMAGE
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleBrowserFileChange}
                      className="hidden"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {BG_PRESETS.map((bg) => {
                      const active = draft.backgroundPreset === bg.id;
                      const isCustom = bg.id === 'custom';
                      return (
                        <button
                          key={bg.id}
                          id={`settings-bg-${bg.id}`}
                          type="button"
                          onClick={() => {
                            if (isCustom && !draft.customBackgroundPath) {
                              handlePickCustomImage();
                            } else {
                              applyImmediatePatch({ backgroundPreset: bg.id });
                            }
                          }}
                          className={`group relative h-12 overflow-hidden rounded-lg border transition-all cursor-pointer ${
                            active
                              ? 'border-[var(--ll-accent)] ring-1 ring-[var(--ll-accent)]/50'
                              : 'border-white/[0.1] hover:border-white/[0.25]'
                          }`}
                        >
                          <div
                            className={`absolute inset-0 bg-cover bg-center ${
                              isCustom && customPreviewSrc ? '' : presetClassName(bg.id)
                            }`}
                            style={
                              isCustom && customPreviewSrc
                                ? { backgroundImage: `url("${customPreviewSrc}")` }
                                : undefined
                            }
                          />
                          <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/80 via-black/15 to-transparent px-1.5 pb-1">
                            <span className="font-mono-code text-[8.5px] font-semibold uppercase tracking-wider text-zinc-100 truncate">
                              {bg.label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* BLUR & DIM Sliders */}
                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex items-center justify-between font-mono-code text-[10px] mb-1.5">
                      <span className="text-zinc-500">BLUR</span>
                      <span className="text-zinc-200">{draft.backgroundBlur}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={draft.backgroundBlur}
                      onChange={(e) =>
                        applyImmediatePatch({ backgroundBlur: Number(e.target.value) })
                      }
                      className="client-slider w-full"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between font-mono-code text-[10px] mb-1.5">
                      <span className="text-zinc-500">DIM</span>
                      <span className="text-[var(--ll-accent)]">{draft.backgroundDim}%</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={85}
                      step={1}
                      value={draft.backgroundDim}
                      onChange={(e) =>
                        applyImmediatePatch({ backgroundDim: Number(e.target.value) })
                      }
                      className="client-slider w-full"
                    />
                  </div>
                </div>
              </section>

              {/* MEMORY */}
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
                        dirtyRef.current = true;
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
                        dirtyRef.current = true;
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

              {/* DISCORD RPC */}
              <section className="ll-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    DISCORD RPC
                  </span>
                  <button
                    id="settings-discord-rpc-toggle"
                    type="button"
                    role="switch"
                    aria-checked={draft.discordRpcEnabled}
                    onClick={() =>
                      applyImmediatePatch({ discordRpcEnabled: !draft.discordRpcEnabled })
                    }
                    className={`rounded-md border px-2.5 py-0.5 font-mono-code text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      draft.discordRpcEnabled
                        ? 'accent-btn border-transparent'
                        : 'border-white/[0.1] bg-black/40 text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {draft.discordRpcEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div>
                  <label
                    htmlFor="settings-discord-app-id"
                    className="block font-mono-code text-[10px] uppercase tracking-[0.14em] text-zinc-500 mb-1.5"
                  >
                    APP ID
                  </label>
                  <input
                    id="settings-discord-app-id"
                    type="text"
                    value={draft.discordAppId ?? ''}
                    onChange={(e) => {
                      dirtyRef.current = true;
                      setDraft((d) => ({
                        ...d,
                        discordAppId: e.target.value.trim() ? e.target.value : null,
                      }));
                    }}
                    onBlur={() =>
                      applyImmediatePatch({
                        discordAppId: draft.discordAppId?.trim() || null,
                      })
                    }
                    placeholder="DEFAULT"
                    className="glass-input h-8 w-full rounded-lg px-2.5 font-mono-code text-[11px]"
                  />
                </div>
              </section>
            </div>

            {/* Right Column: Accounts, Java, JVM Args, Network */}
            <div className="space-y-5">
              {/* ACCOUNTS */}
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

                <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                  {accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className={`flex items-center justify-between gap-2.5 rounded-lg border px-2.5 py-2 ${
                        acc.isActive
                          ? 'll-card-active'
                          : 'border-white/[0.06] bg-black/35'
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
                            onClick={async () => {
                              await api.setActiveAccount(acc.id);
                              onAccountsChanged();
                            }}
                            className="rounded border border-white/[0.09] px-2 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                          >
                            USE
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await api.removeAccount(acc.id);
                            onAccountsChanged();
                          }}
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

              {/* JAVA */}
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
                        onClick={() => updateJavaPref({ ...javaPref, mode: m })}
                        className={`rounded px-2.5 py-0.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                          javaPref.mode === m
                            ? 'accent-btn'
                            : 'text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {javaPref.mode === 'manual' ? (
                  <input
                    type="text"
                    value={javaPref.manualPath}
                    onChange={(e) => updateJavaPref({ ...javaPref, manualPath: e.target.value })}
                    placeholder="/path/to/bin/java"
                    className="glass-input h-8 w-full rounded-lg px-3 font-mono-code text-[11.5px]"
                  />
                ) : (
                  <div className="space-y-2">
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
                  </div>
                )}
              </section>

              {/* JVM ARGS */}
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
                        onClick={() => {
                          dirtyRef.current = true;
                          setDraft((d) => ({ ...d, defaultJvmArgs: p.args }));
                        }}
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
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setDraft((d) => ({ ...d, defaultJvmArgs: e.target.value }));
                  }}
                  className="glass-input w-full rounded-lg px-3 py-2 font-mono-code text-[11px] leading-relaxed resize-none"
                />
              </section>

              {/* NETWORK */}
              <section className="ll-card rounded-xl p-4 grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label
                    htmlFor="settings-server-ip"
                    className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5"
                  >
                    SERVER IP
                  </label>
                  <input
                    id="settings-server-ip"
                    type="text"
                    value={draft.serverStatusIp}
                    onChange={(e) => {
                      dirtyRef.current = true;
                      setDraft((d) => ({ ...d, serverStatusIp: e.target.value }));
                    }}
                    className="glass-input h-8 w-full rounded-lg px-2.5 font-mono-code text-[11.5px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-threads"
                    className="block font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5"
                  >
                    THREADS
                  </label>
                  <input
                    id="settings-threads"
                    type="number"
                    min={2}
                    max={32}
                    value={draft.maxConcurrentDownloads}
                    onChange={(e) => {
                      dirtyRef.current = true;
                      setDraft((d) => ({
                        ...d,
                        maxConcurrentDownloads: Math.max(
                          2,
                          Math.min(32, Number(e.target.value) || 8)
                        ),
                      }));
                    }}
                    className="glass-input h-8 w-full rounded-lg px-2.5 font-mono-code text-[11.5px]"
                  />
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
