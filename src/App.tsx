import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { InstanceModal } from './components/InstanceModal';
import { MicrosoftLoginModal } from './components/MicrosoftLoginModal';
import { CommandPalette } from './components/CommandPalette';
import { HomeView } from './views/HomeView';
import { PacksView } from './views/PacksView';
import { InstancesView } from './views/InstancesView';
import { ModBrowserView } from './views/ModBrowserView';
import { ConsoleView } from './views/ConsoleView';
import { SettingsView } from './views/SettingsView';
import { api, DEFAULT_SETTINGS, formatError } from './lib/tauri';
import { getJavaMismatchHint } from './lib/javaVersions';
import {
  LAUNCHER_LOOKS,
  readStoredLauncherLook,
  saveStoredLauncherLook,
  type LauncherLookId,
} from './lib/looks';
import type {
  Account,
  ConsoleLogEvent,
  CreateInstanceRequest,
  DiscordRpcStatus,
  DownloadProgressEvent,
  Instance,
  JavaInstallation,
  LauncherSettings,
  LaunchState,
  NavTab,
  SignaturePack,
  SignatureProgressEvent,
  UpdateInstanceRequest,
} from './types/launcher';

interface ToastItem {
  id: number;
  message: string;
  type: 'info' | 'error';
}

export type TqqAccentId = 'ichika' | 'nino' | 'miku' | 'yotsuba' | 'itsuki';

export interface TqqAccentOption {
  id: TqqAccentId;
  name: string;
  hex: string;
  rgb: string;
  hover: string;
  active: string;
  fg: string;
}

export const TQQ_ACCENTS: TqqAccentOption[] = [
  {
    id: 'ichika',
    name: 'Ichika',
    hex: '#E8A89A',
    rgb: '232, 168, 154',
    hover: '#F0B9AD',
    active: '#D99384',
    fg: '#09090b',
  },
  {
    id: 'nino',
    name: 'Nino',
    hex: '#D94B8C',
    rgb: '217, 75, 140',
    hover: '#E3609B',
    active: '#C13B78',
    fg: '#ffffff',
  },
  {
    id: 'miku',
    name: 'Miku',
    hex: '#2C6B9E',
    rgb: '44, 107, 158',
    hover: '#387EB5',
    active: '#225884',
    fg: '#ffffff',
  },
  {
    id: 'yotsuba',
    name: 'Yotsuba',
    hex: '#3FA34D',
    rgb: '63, 163, 77',
    hover: '#4EB55C',
    active: '#338A3F',
    fg: '#070709',
  },
  {
    id: 'itsuki',
    name: 'Itsuki',
    hex: '#D9383A',
    rgb: '217, 56, 58',
    hover: '#E54E50',
    active: '#C02B2D',
    fg: '#ffffff',
  },
];

const TQQ_ENABLED_KEY = 'loser.tqq.enabled';
const TQQ_ACCENT_KEY = 'loser.tqq.accent';

function readStoredTqqEnabled(): boolean {
  try {
    return window.localStorage.getItem(TQQ_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function readStoredTqqAccent(): TqqAccentId {
  try {
    const raw = window.localStorage.getItem(TQQ_ACCENT_KEY);
    if (TQQ_ACCENTS.some((a) => a.id === raw)) {
      return raw as TqqAccentId;
    }
  } catch {
    // ignore storage errors
  }
  return 'ichika';
}

const PERFORMANCE_PRESET_MODS = ['sodium', 'lithium', 'ferrite-core'] as const;

function pickMostRecentlyPlayed(list: Instance[]): Instance | null {
  if (list.length === 0) return null;
  let latest: Instance | null = null;
  let latestTs = -Infinity;
  for (const inst of list) {
    if (!inst.lastPlayed) continue;
    const ts = Date.parse(inst.lastPlayed);
    if (!Number.isNaN(ts) && ts > latestTs) {
      latestTs = ts;
      latest = inst;
    }
  }
  if (latest) return latest;

  let newest: Instance | null = null;
  let newestTs = -Infinity;
  for (const inst of list) {
    const ts = Date.parse(inst.createdAt);
    if (!Number.isNaN(ts) && ts > newestTs) {
      newestTs = ts;
      newest = inst;
    }
  }
  return newest ?? list[0] ?? null;
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettings] = useState<LauncherSettings>(DEFAULT_SETTINGS);
  const [javaRuntimes, setJavaRuntimes] = useState<JavaInstallation[]>([]);
  const [discordRpcStatus, setDiscordRpcStatus] = useState<DiscordRpcStatus | null>(null);
  const [packs, setPacks] = useState<SignaturePack[]>([]);
  const [installingPackIds, setInstallingPackIds] = useState<Set<string>>(new Set());
  const [packErrors, setPackErrors] = useState<Record<string, string>>({});
  const [launchState, setLaunchState] = useState<LaunchState>({
    state: 'Idle',
    instanceId: null,
    message: null,
    exitCode: null,
  });
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressEvent | null>(null);
  const [packProgress, setPackProgress] = useState<Record<string, SignatureProgressEvent>>({});
  const [logs, setLogs] = useState<ConsoleLogEvent[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingInstance, setEditingInstance] = useState<Instance | null>(null);
  const [msModalOpen, setMsModalOpen] = useState(false);
  const [msError, setMsError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickStarting, setQuickStarting] = useState(false);
  const [launcherLook, setLauncherLook] = useState<LauncherLookId>(readStoredLauncherLook);
  const [tqqEnabled, setTqqEnabled] = useState<boolean>(readStoredTqqEnabled);
  const [tqqAccent, setTqqAccent] = useState<TqqAccentId>(readStoredTqqAccent);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<number[]>([]);
  const presetQueueInFlightRef = useRef<Set<string>>(new Set());

  const notify = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimersRef.current = toastTimersRef.current.filter((t) => t !== timer);
    }, 3200);
    toastTimersRef.current.push(timer);
  }, []);

  useEffect(() => {
    return () => {
      toastTimersRef.current.forEach((id) => window.clearTimeout(id));
      toastTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.look = launcherLook;
  }, [launcherLook]);

  const handleSelectLauncherLook = useCallback(
    (id: LauncherLookId) => {
      setLauncherLook(id);
      saveStoredLauncherLook(id);
      const option = LAUNCHER_LOOKS.find((look) => look.id === id);
      if (option) {
        notify(`Look: ${option.name}`);
      }
    },
    [notify]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (tqqEnabled) {
      const accent = TQQ_ACCENTS.find((a) => a.id === tqqAccent) ?? TQQ_ACCENTS[0];
      root.dataset.tqq = 'on';
      root.style.setProperty('--accent', accent.hex);
      root.style.setProperty('--accent-rgb', accent.rgb);
      root.style.setProperty('--accent-hover', accent.hover);
      root.style.setProperty('--accent-active', accent.active);
      root.style.setProperty('--accent-fg', accent.fg);
    } else {
      delete root.dataset.tqq;
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-rgb');
      root.style.removeProperty('--accent-hover');
      root.style.removeProperty('--accent-active');
      root.style.removeProperty('--accent-fg');
    }
  }, [tqqEnabled, tqqAccent]);

  const toggleTqqMode = useCallback(() => {
    setTqqEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TQQ_ENABLED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      notify(next ? 'Quintuplets Mode enabled' : 'Quintuplets Mode disabled');
      return next;
    });
  }, [notify]);

  const handleSelectTqqAccent = useCallback((id: TqqAccentId) => {
    setTqqAccent(id);
    try {
      window.localStorage.setItem(TQQ_ACCENT_KEY, id);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshInstances = useCallback(async () => {
    const list = await api.listInstances();
    setInstances(list);
    setSelectedId((prev) => {
      if (prev && list.some((i) => i.id === prev)) return prev;
      return pickMostRecentlyPlayed(list)?.id ?? null;
    });
  }, []);

  const refreshAccounts = useCallback(async () => {
    setAccounts(await api.getAccounts());
  }, []);

  const refreshDiscordRpcStatus = useCallback(() => {
    api.getDiscordRpcStatus().then(setDiscordRpcStatus).catch(() => {});
  }, []);

  useEffect(() => {
    refreshInstances().catch(() => {});
    refreshAccounts().catch(() => {});
    api.getSettings().then(setSettings).catch(() => {});
    api.getDiscordRpcStatus().then(setDiscordRpcStatus).catch(() => {});
    api.getLaunchState().then(setLaunchState).catch(() => {});
    api.getConsoleHistory().then(setLogs).catch(() => {});
    api
      .getSignaturePacks()
      .then(setPacks)
      .catch(() => setPacks([]));

    let active = true;
    const unsubs: Array<() => void> = [];

    api
      .onDiscordRpcStatus((status) => {
        if (!active) return;
        setDiscordRpcStatus(status);
        setSettings((prev) =>
          prev.discordRpcEnabled === status.enabled && prev.discordRpcMode === status.mode
            ? prev
            : { ...prev, discordRpcEnabled: status.enabled, discordRpcMode: status.mode }
        );
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onDownloadProgress((ev) => {
        if (!active) return;
        setDownloadProgress(ev.done ? null : ev);
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onConsoleLog((ev) => {
        if (!active) return;
        setLogs((prev) => {
          const next = [...prev, ev];
          return next.length > 2000 ? next.slice(next.length - 2000) : next;
        });
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onLaunchState((ev) => {
        if (!active) return;
        setLaunchState(ev);
        if (ev.state === 'Idle' || ev.state === 'Crashed') {
          setDownloadProgress(null);
        }
        if (ev.state === 'Running' || ev.state === 'Idle') {
          refreshInstances().catch(() => {});
        }
        if (ev.state === 'Running' || ev.state === 'Idle' || ev.state === 'Crashed') {
          api
            .getDiscordRpcStatus()
            .then((st) => {
              if (active) setDiscordRpcStatus(st);
            })
            .catch(() => {});
        }
        if (ev.state === 'Crashed') {
          notify(ev.message || 'CRASHED', 'error');
        }
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onMsAuthComplete((account) => {
        if (!active) return;
        setMsError(null);
        setMsModalOpen(false);
        refreshAccounts().catch(() => {});
        notify(`${account.username} · ONLINE`);
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onMsAuthError((err) => {
        if (!active) return;
        setMsError(err.message);
        notify(err.message, 'error');
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onSignatureProgress((ev) => {
        if (!active) return;
        setPackProgress((prev) => {
          if (ev.done) {
            const next = { ...prev };
            delete next[ev.packId];
            return next;
          }
          return { ...prev, [ev.packId]: ev };
        });
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    return () => {
      active = false;
      unsubs.forEach((fn) => fn());
    };
  }, [refreshInstances, refreshAccounts, notify]);

  useEffect(() => {
    let active = true;
    api
      .detectJavaInstallations()
      .then((list) => {
        if (active) setJavaRuntimes(list);
      })
      .catch(() => {
        if (active) setJavaRuntimes([]);
      });
    return () => {
      active = false;
    };
  }, [settings.javaPathOverride]);

  const selectedInstance = useMemo(
    () => instances.find((i) => i.id === selectedId) ?? pickMostRecentlyPlayed(instances),
    [instances, selectedId]
  );

  const selectedJavaMismatch = useMemo(
    () => getJavaMismatchHint(selectedInstance, settings.javaPathOverride, javaRuntimes),
    [selectedInstance, settings.javaPathOverride, javaRuntimes]
  );

  const activeAccount = useMemo(
    () => accounts.find((a) => a.isActive) ?? accounts[0] ?? null,
    [accounts]
  );

  const errorCount = useMemo(() => logs.filter((l) => l.level === 'ERROR').length, [logs]);

  const handleDismissPackError = useCallback((packId: string) => {
    setPackErrors((prev) => {
      if (!(packId in prev)) return prev;
      const next = { ...prev };
      delete next[packId];
      return next;
    });
  }, []);

  const handleInstallPack = useCallback(
    async (pack: SignaturePack, includeOptional = true) => {
      handleDismissPackError(pack.id);
      setInstallingPackIds((prev) => new Set(prev).add(pack.id));
      try {
        const res = await api.installSignaturePack(pack.id, includeOptional);
        await refreshInstances();
        setSelectedId(res.instance.id);
        notify(
          res.skippedOptional.length > 0
            ? `INSTALLED ${res.instance.name} (${res.skippedOptional.length} OPT SKIPPED)`
            : `INSTALLED ${res.instance.name}`
        );
      } catch (err) {
        const message = formatError(err, 'INSTALL FAILED');
        setPackErrors((prev) => ({ ...prev, [pack.id]: message }));
        notify(message, 'error');
      } finally {
        setPackProgress((prev) => {
          if (!(pack.id in prev)) return prev;
          const next = { ...prev };
          delete next[pack.id];
          return next;
        });
        setInstallingPackIds((prev) => {
          const next = new Set(prev);
          next.delete(pack.id);
          return next;
        });
      }
    },
    [handleDismissPackError, notify, refreshInstances]
  );

  const handleSwitchAccount = async (accountId: string) => {
    try {
      const switched = await api.setActiveAccount(accountId);
      await refreshAccounts();
      notify(`${switched.username}`);
    } catch (err) {
      notify(formatError(err, 'FAILED'), 'error');
    }
  };

  const queuePerformancePresetMods = useCallback(
    async (instance: Instance) => {
      if (instance.loader !== 'Fabric' || presetQueueInFlightRef.current.has(instance.id)) {
        return;
      }
      presetQueueInFlightRef.current.add(instance.id);
      const uniqueSlugs = Array.from(new Set(PERFORMANCE_PRESET_MODS));
      try {
        const results = await Promise.allSettled(
          uniqueSlugs.map((slug) => api.installModrinthMod(instance.id, slug))
        );
        await refreshInstances().catch(() => {});
        const installedCount = results.filter((r) => r.status === 'fulfilled').length;
        if (installedCount === uniqueSlugs.length) {
          notify(`Performance preset ready (${installedCount} mods)`);
        } else if (installedCount > 0) {
          notify(`Installed ${installedCount}/${uniqueSlugs.length} performance mods`);
        } else {
          notify('Performance mods skipped (offline or unavailable)', 'error');
        }
      } finally {
        presetQueueInFlightRef.current.delete(instance.id);
      }
    },
    [notify, refreshInstances]
  );

  const handleSaveInstance = async (
    payload: CreateInstanceRequest | UpdateInstanceRequest,
    isEdit: boolean,
    options?: { installPerformancePreset?: boolean }
  ) => {
    if (isEdit) {
      const updated = await api.updateInstance(payload as UpdateInstanceRequest);
      await refreshInstances();
      setSelectedId(updated.id);
      notify(`UPDATED ${updated.name}`);
    } else {
      const created = await api.createInstance(payload as CreateInstanceRequest);
      await refreshInstances();
      setSelectedId(created.id);
      notify(`CREATED ${created.name}`);
      if (options?.installPerformancePreset && created.loader === 'Fabric') {
        notify(`Queueing performance mods for ${created.name}…`);
        void queuePerformancePresetMods(created);
      }
    }
  };

  const handleQuickPlayDefault = async () => {
    if (quickStarting) return;
    setQuickStarting(true);
    try {
      const created = await api.createInstance({
        name: 'Daily 1.21.4',
        mcVersion: '1.21.4',
        loader: 'Fabric',
        loaderVersion: null,
        ramMinMb: settings.defaultRamMinMb,
        ramMaxMb: settings.defaultRamMaxMb,
        jvmArgs: settings.defaultJvmArgs,
        width: 1280,
        height: 720,
      });
      setSelectedId(created.id);
      await refreshInstances();
      await queuePerformancePresetMods(created);
      await handleLaunch(created.id);
    } catch (err) {
      notify(formatError(err, 'QUICK START FAILED'), 'error');
    } finally {
      setQuickStarting(false);
    }
  };

  const handleDeleteInstance = async (inst: Instance) => {
    try {
      await api.deleteInstance(inst.id);
      await refreshInstances();
      notify(`DELETED ${inst.name}`);
    } catch (err) {
      notify(formatError(err, 'FAILED'), 'error');
    }
  };

  const handleLaunch = async (id: string) => {
    setSelectedId(id);
    setDownloadProgress(null);
    setActiveTab('home');
    try {
      await api.launchInstance(id);
    } catch (err) {
      notify(formatError(err, 'LAUNCH FAILED'), 'error');
    }
  };

  const handleKill = async () => {
    try {
      await api.killInstance();
    } catch (err) {
      notify(formatError(err, 'FAILED'), 'error');
    }
  };

  const handleOpenFolder = async (id: string) => {
    try {
      await api.openInstanceFolder(id);
    } catch (err) {
      notify(formatError(err, 'FAILED'), 'error');
    }
  };

  const handleClearConsole = async () => {
    try {
      await api.clearConsoleHistory();
      setLogs([]);
    } catch (err) {
      notify(formatError(err, 'FAILED'), 'error');
    }
  };

  const handleSaveSettings = async (next: LauncherSettings) => {
    const saved = await api.saveSettings(next);
    setSettings(saved);
    api.getDiscordRpcStatus().then(setDiscordRpcStatus).catch(() => {});
  };

  return (
    <div className="bento-backdrop relative flex h-screen w-screen flex-col overflow-hidden text-zinc-100">
      <TitleBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        accounts={accounts}
        activeAccount={activeAccount}
        onSwitchAccount={handleSwitchAccount}
        onOpenMsLogin={() => {
          setMsError(null);
          setMsModalOpen(true);
        }}
        launchState={launchState}
        downloadProgress={downloadProgress}
        packProgress={packProgress}
        errorCount={errorCount}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      {/* Full-bleed Home Canvas / Padded View Canvas for other tabs */}
      <main
        className={`relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden ${
          activeTab === 'home' ? '' : 'px-4 pb-4 pt-16'
        }`}
      >
        {activeTab === 'home' && (
          <HomeView
            instances={instances}
            selectedInstance={selectedInstance}
            onSelectInstance={setSelectedId}
            onNewInstance={() => {
              setEditingInstance(null);
              setModalOpen(true);
            }}
            onQuickPlayDefault={handleQuickPlayDefault}
            quickStarting={quickStarting}
            onEditInstance={(inst) => {
              setEditingInstance(inst);
              setModalOpen(true);
            }}
            onLaunch={handleLaunch}
            onKill={handleKill}
            onOpenFolder={handleOpenFolder}
            launchState={launchState}
            downloadProgress={downloadProgress}
            onNavigate={setActiveTab}
            tqqEnabled={tqqEnabled}
            javaMismatchHint={selectedJavaMismatch}
          />
        )}

          {activeTab === 'packs' && (
            <PacksView
              packs={packs}
              instances={instances}
              launchState={launchState}
              packProgress={packProgress}
              installingIds={installingPackIds}
              packErrors={packErrors}
              onDismissError={handleDismissPackError}
              onInstallPack={handleInstallPack}
              onPlayPack={handleLaunch}
            />
          )}

          {activeTab === 'instances' && (
            <InstancesView
              instances={instances}
              selectedInstanceId={selectedInstance?.id ?? null}
              launchState={launchState}
              onSelect={setSelectedId}
              onNew={() => {
                setEditingInstance(null);
                setModalOpen(true);
              }}
              onEdit={(inst) => {
                setEditingInstance(inst);
                setModalOpen(true);
              }}
              onDelete={handleDeleteInstance}
              onOpenFolder={handleOpenFolder}
              onLaunch={handleLaunch}
              onInstancesChanged={refreshInstances}
              onNotify={notify}
            />
          )}

          {activeTab === 'mods' && (
            <ModBrowserView
              selectedInstance={selectedInstance}
              onModsChanged={refreshInstances}
              onNotify={notify}
            />
          )}

          {activeTab === 'console' && (
            <ConsoleView
              logs={logs}
              launchState={launchState}
              selectedInstance={selectedInstance}
              onLaunch={handleLaunch}
              onClear={handleClearConsole}
              onKill={handleKill}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              accounts={accounts}
              settings={settings}
              onAccountsChanged={refreshAccounts}
              onOpenMsLogin={() => {
                setMsError(null);
                setMsModalOpen(true);
              }}
              onSaveSettings={handleSaveSettings}
              discordRpcStatus={discordRpcStatus}
              onDiscordRpcStatusChange={(status) => {
                setDiscordRpcStatus(status);
                setSettings((prev) =>
                  prev.discordRpcEnabled === status.enabled &&
                  prev.discordRpcMode === status.mode
                    ? prev
                    : {
                        ...prev,
                        discordRpcEnabled: status.enabled,
                        discordRpcMode: status.mode,
                      }
                );
              }}
              onRefreshDiscordRpcStatus={refreshDiscordRpcStatus}
              onNotify={notify}
              launcherLook={launcherLook}
              onSelectLauncherLook={handleSelectLauncherLook}
              tqqEnabled={tqqEnabled}
              tqqAccent={tqqAccent}
              onToggleTqqMode={toggleTqqMode}
              onSelectTqqAccent={handleSelectTqqAccent}
            />
          )}
      </main>

      <InstanceModal
        open={modalOpen}
        editing={editingInstance}
        defaults={settings}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveInstance}
      />

      <MicrosoftLoginModal
        open={msModalOpen}
        errorMessage={msError}
        onClearError={() => setMsError(null)}
        onClose={() => {
          setMsError(null);
          setMsModalOpen(false);
        }}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeTab={activeTab}
        instances={instances}
        selectedInstanceId={selectedInstance?.id ?? null}
        packs={packs}
        launchState={launchState}
        onSelectTab={setActiveTab}
        onSelectInstance={setSelectedId}
        onLaunchInstance={handleLaunch}
        onOpenFolder={handleOpenFolder}
        onKillInstance={handleKill}
        onNewInstance={() => {
          setEditingInstance(null);
          setModalOpen(true);
        }}
        onOpenMsLogin={() => {
          setMsError(null);
          setMsModalOpen(true);
        }}
        onInstallPack={(pack) => handleInstallPack(pack, true)}
        launcherLook={launcherLook}
        onSelectLauncherLook={handleSelectLauncherLook}
        tqqEnabled={tqqEnabled}
        onToggleTqqMode={toggleTqqMode}
      />

      {/* Minimal Monochrome Toast Stack */}
      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`bento-popover pointer-events-auto flex items-center gap-2 rounded-[12px] px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wider ${
              t.type === 'error' ? 'border-red-500/40 text-red-200' : 'text-zinc-100'
            }`}
          >
            {t.type === 'error' ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#f87171]" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#34d399]" />
            )}
            <span className="max-w-[260px] truncate">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="ml-1 text-zinc-500 hover:text-white cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
