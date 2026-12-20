import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { BackgroundLayer } from './components/BackgroundLayer';
import { InstanceModal } from './components/InstanceModal';
import { MicrosoftLoginModal } from './components/MicrosoftLoginModal';
import { HomeView } from './views/HomeView';
import { PacksView } from './views/PacksView';
import { InstancesView } from './views/InstancesView';
import { ModBrowserView } from './views/ModBrowserView';
import { SkinsView } from './views/SkinsView';
import { MediaView } from './views/MediaView';
import { ConsoleView } from './views/ConsoleView';
import { SettingsView } from './views/SettingsView';
import { api, applyThemeAttributes } from './lib/tauri';
import { checkForUpdate, installUpdate, restartApp } from './lib/updater';
import type { UpdateInfo } from './lib/updater';
import type {
  Account,
  BedrockStatus,
  ConsoleLogEvent,
  CreateInstanceRequest,
  DownloadProgressEvent,
  EditionMode,
  Instance,
  LauncherSettings,
  LaunchState,
  NavTab,
  SignatureProgressEvent,
  UpdateInstanceRequest,
} from './types/launcher';

const FALLBACK_SETTINGS: LauncherSettings = {
  defaultRamMinMb: 2048,
  defaultRamMaxMb: 4096,
  defaultJvmArgs:
    '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC',
  serverStatusIp: 'mc.hypixel.net',
  maxConcurrentDownloads: 12,
  colorTheme: 'ice',
  backgroundPreset: 'void',
  customBackgroundPath: null,
  backgroundBlur: 0,
  backgroundDim: 45,
  uiStyle: 'modern',
  discordRpcEnabled: true,
  discordAppId: null,
  customJavaPath: null,
};

interface ToastItem {
  id: number;
  message: string;
  type: 'info' | 'error';
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettings] = useState<LauncherSettings>(FALLBACK_SETTINGS);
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
  const msModalOpenRef = useRef(msModalOpen);
  useEffect(() => {
    msModalOpenRef.current = msModalOpen;
  }, [msModalOpen]);
  const [msError, setMsError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [bedrockStatus, setBedrockStatus] = useState<BedrockStatus>({
    available: false,
    comMojangPath: null,
  });
  const [edition, setEdition] = useState<EditionMode>('java');
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updating, setUpdating] = useState(false);
  const [updateInstalled, setUpdateInstalled] = useState(false);

  const checkUpdate = useCallback(async () => {
    const result = await checkForUpdate();
    setAvailableUpdate(result);
    return result;
  }, []);

  const installAvailableUpdate = useCallback(async () => {
    setUpdating(true);
    try {
      const installed = await installUpdate(({ downloaded, total }) => {
        setUpdateProgress(total ? Math.min(100, Math.round(downloaded / total * 100)) : 0);
      });
      setUpdateInstalled(installed);
    } catch {
      setUpdating(false);
    }
  }, []);

  const notify = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const refreshInstances = useCallback(async () => {
    const list = await api.listInstances();
    setInstances(list);
    setSelectedId((prev) => {
      if (prev && list.some((i) => i.id === prev)) return prev;
      return list[0]?.id ?? null;
    });
  }, []);

  const refreshAccounts = useCallback(async () => {
    setAccounts(await api.getAccounts());
  }, []);

  // Keep HTML data attributes synced with settings immediately
  useEffect(() => {
    applyThemeAttributes(settings.colorTheme, settings.uiStyle);
  }, [settings.colorTheme, settings.uiStyle]);

  useEffect(() => { checkUpdate().catch(() => {}); }, [checkUpdate]);

  useEffect(() => {
    refreshInstances().catch(() => {});
    refreshAccounts().catch(() => {});
    api.getSettings().then(setSettings).catch(() => {});
    api.getLaunchState().then(setLaunchState).catch(() => {});
    api.getConsoleHistory().then(setLogs).catch(() => {});
    api.getBedrockStatus().then(setBedrockStatus).catch(() => {});

    let active = true;
    const unsubs: Array<() => void> = [];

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
        if (ev.state === 'Running' || ev.state === 'Idle') {
          refreshInstances().catch(() => {});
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
        notify(`${account.username} • ONLINE`);
      })
      .then((u) => (active ? unsubs.push(u) : u()))
      .catch(() => {});

    api
      .onMsAuthError((err) => {
        if (!active || !msModalOpenRef.current) return;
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
  }, [refreshInstances, refreshAccounts, notify, checkUpdate]);

  const selectedInstance = useMemo(
    () => instances.find((i) => i.id === selectedId) ?? instances[0] ?? null,
    [instances, selectedId]
  );

  const activeAccount = useMemo(
    () => accounts.find((a) => a.isActive) ?? accounts[0] ?? null,
    [accounts]
  );

  const errorCount = useMemo(() => logs.filter((l) => l.level === 'ERROR').length, [logs]);

  const patchSettings = useCallback((patch: Partial<LauncherSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      applyThemeAttributes(next.colorTheme, next.uiStyle);
      api.saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleSwitchAccount = async (accountId: string) => {
    try {
      const switched = await api.setActiveAccount(accountId);
      await refreshAccounts();
      notify(`${switched.username}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleSaveInstance = async (
    payload: CreateInstanceRequest | UpdateInstanceRequest,
    isEdit: boolean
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
    }
  };

  const handleDeleteInstance = async (inst: Instance) => {
    try {
      await api.deleteInstance(inst.id);
      await refreshInstances();
      notify(`DELETED ${inst.name}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleLaunch = async (id: string, quickJoinServer?: string | null) => {
    setSelectedId(id);
    setDownloadProgress(null);
    setActiveTab('home');
    try {
      await api.launchInstance(id, quickJoinServer);
      if (quickJoinServer) notify(`JOINING ${quickJoinServer}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'LAUNCH FAILED', 'error');
    }
  };

  const handleLaunchBedrock = async () => {
    try {
      await api.launchBedrock();
      notify('LAUNCHED BEDROCK');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'LAUNCH FAILED', 'error');
    }
  };

  const handleLaunchBedrockServer = async (name: string, ip: string, port: number) => {
    try {
      await api.launchBedrockServer(name, ip, port);
      notify(`JOINING ${ip}:${port}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'JOIN FAILED', 'error');
    }
  };

  const handleOpenBedrockFolder = async () => {
    try {
      await api.openBedrockFolder();
      notify('FOLDER OPENED');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleKill = async () => {
    try {
      await api.killInstance();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleOpenFolder = async (id: string) => {
    try {
      await api.openInstanceFolder(id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  const handleClearConsole = async () => {
    await api.clearConsoleHistory();
    setLogs([]);
  };

  const handleSaveSettings = async (next: LauncherSettings) => {
    setSettings(await api.saveSettings(next));
  };

  const handleChangeServerIp = async (ip: string) => {
    patchSettings({ serverStatusIp: ip });
  };

  return (
    <div
      className="relative flex h-screen w-screen overflow-hidden text-zinc-100"
      style={{ backgroundColor: 'var(--ll-canvas)' }}
    >
      {/* Dynamic Offline Preset / Custom Background Layer */}
      <BackgroundLayer
        preset={settings.backgroundPreset}
        customPath={settings.customBackgroundPath}
        blur={settings.backgroundBlur}
        dim={settings.backgroundDim}
        uiStyle={settings.uiStyle}
        isOverlayTab={activeTab !== 'home'}
      />

      {/* Slim 64px Icon Rail */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        accounts={accounts}
        activeAccount={activeAccount}
        onSwitchAccount={handleSwitchAccount}
        onOpenMsLogin={() => {
          setMsError(null);
          setMsModalOpen(true);
        }}
        uiStyle={settings.uiStyle}
        onToggleUiStyle={() =>
          patchSettings({ uiStyle: settings.uiStyle === 'pixel' ? 'modern' : 'pixel' })
        }
        launchState={launchState}
        errorCount={errorCount}
      />

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar update={availableUpdate} updating={updating} progress={updateProgress} installed={updateInstalled} onInstall={installAvailableUpdate} onRestart={() => restartApp()} />

        <main className="min-h-0 flex-1 overflow-hidden">
          {activeTab === 'home' && (
            <HomeView
              instances={instances}
              selectedInstance={selectedInstance}
              onSelectInstance={setSelectedId}
              onNewInstance={() => {
                setEditingInstance(null);
                setModalOpen(true);
              }}
              onLaunch={handleLaunch}
              onKill={handleKill}
              launchState={launchState}
              downloadProgress={downloadProgress}
              serverIp={settings.serverStatusIp}
              onChangeServerIp={handleChangeServerIp}
              onNavigate={setActiveTab}
              bedrockStatus={bedrockStatus}
              edition={edition}
              onChangeEdition={setEdition}
              onLaunchBedrock={handleLaunchBedrock}
              onLaunchBedrockServer={handleLaunchBedrockServer}
              onOpenBedrockFolder={handleOpenBedrockFolder}
            />
          )}

          {activeTab === 'packs' && (
            <PacksView
              instances={instances}
              packProgress={packProgress}
              onInstalled={(inst, skipped) => {
                refreshInstances().catch(() => {});
                setSelectedId(inst.id);
                notify(
                  skipped > 0
                    ? `INSTALLED ${inst.name} (${skipped} OPT SKIPPED)`
                    : `INSTALLED ${inst.name}`
                );
              }}
              onPlayPack={handleLaunch}
              onNotify={notify}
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

          {activeTab === 'skins' && (
            <SkinsView activeAccount={activeAccount} onNotify={notify} />
          )}

          {activeTab === 'media' && (
            <MediaView onNotify={notify} />
          )}

          {activeTab === 'console' && (
            <ConsoleView
              logs={logs}
              launchState={launchState}
              onClear={handleClearConsole}
              onKill={handleKill}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              accounts={accounts}
              settings={settings}
              onPatchSettings={patchSettings}
              onAccountsChanged={refreshAccounts}
              onOpenMsLogin={() => {
                setMsError(null);
                setMsModalOpen(true);
              }}
              onSaveSettings={handleSaveSettings}
              onNotify={notify}
              updateInfo={availableUpdate}
              onCheckUpdates={checkUpdate}
            />
          )}
        </main>
      </div>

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

      {/* Minimal Toast Stack */}
      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`glass-popover pointer-events-auto flex items-center gap-2 rounded-lg px-3 py-2 font-mono-code text-[10.5px] font-semibold uppercase tracking-wider ${
              t.type === 'error'
                ? 'border-[#EF4444]/40 text-red-200'
                : 'text-zinc-100'
            }`}
          >
            {t.type === 'error' ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--ll-accent)]" />
            )}
            <span className="max-w-[260px] truncate">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="ml-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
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
