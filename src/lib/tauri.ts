import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { buildConsoleExportFilename, redactConsoleText } from './consoleLogs';
import type {
  Account,
  ConsoleLogEvent,
  CreateInstanceRequest,
  DeviceCodePrompt,
  DiscordRpcMode,
  DiscordRpcStatus,
  DownloadProgressEvent,
  ExportConsoleLogResult,
  InstalledMod,
  InstallSignaturePackResult,
  Instance,
  InstanceDiskUsage,
  JavaInstallation,
  LauncherSettings,
  LaunchState,
  LoaderVersionInfo,
  MinecraftVersionInfo,
  ModLoaderKind,
  ModrinthModHit,
  ModrinthSearchResponse,
  MsAuthErrorEvent,
  SignaturePack,
  SignatureProgressEvent,
  UpdateInstanceRequest,
} from '../types/launcher';

export function formatError(err: unknown, fallback = 'Operation failed'): string {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

declare const __APP_VERSION__: string | undefined;

const APP_FALLBACK_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '1.0.0';

// ---------------------------------------------------------------------------
// Browser Mock Event Bus & Persistence (used when not inside Tauri WebView)
// ---------------------------------------------------------------------------

type EventCallback<T> = (payload: T) => void;

const mockListeners: {
  download: Set<EventCallback<DownloadProgressEvent>>;
  console: Set<EventCallback<ConsoleLogEvent>>;
  launch: Set<EventCallback<LaunchState>>;
  msComplete: Set<EventCallback<Account>>;
  msError: Set<EventCallback<MsAuthErrorEvent>>;
  signatureProgress: Set<EventCallback<SignatureProgressEvent>>;
  discordRpc: Set<EventCallback<DiscordRpcStatus>>;
} = {
  download: new Set(),
  console: new Set(),
  launch: new Set(),
  msComplete: new Set(),
  msError: new Set(),
  signatureProgress: new Set(),
  discordRpc: new Set(),
};

function emitMockDiscordRpc(status: DiscordRpcStatus) {
  mockListeners.discordRpc.forEach((cb) => cb(status));
}

function emitMockSignatureProgress(ev: SignatureProgressEvent) {
  mockListeners.signatureProgress.forEach((cb) => cb(ev));
}

let mockMsLoginTimer: number | null = null;

function emitMockMsComplete(acc: Account) {
  mockListeners.msComplete.forEach((cb) => cb(acc));
}

function emitMockDownload(ev: DownloadProgressEvent) {
  mockListeners.download.forEach((cb) => cb(ev));
}

function emitMockConsole(ev: ConsoleLogEvent) {
  mockConsoleHistory.push(ev);
  if (mockConsoleHistory.length > 2000) mockConsoleHistory.shift();
  mockListeners.console.forEach((cb) => cb(ev));
}

function emitMockLaunch(ev: LaunchState) {
  mockLaunchState = ev;
  mockListeners.launch.forEach((cb) => cb(ev));
}

const STORAGE_KEYS = {
  instances: 'loser_launcher_mock_instances_v1',
  accounts: 'loser_launcher_mock_accounts_v1',
  settings: 'loser_launcher_mock_settings_v1',
  mods: 'loser_launcher_mock_mods_v1',
};

export const DEFAULT_JVM_ARGS =
  '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC';

export const DEFAULT_SETTINGS: LauncherSettings = {
  defaultRamMinMb: 2048,
  defaultRamMaxMb: 4096,
  defaultJvmArgs: DEFAULT_JVM_ARGS,
  maxConcurrentDownloads: 12,
  javaPathOverride: null,
  discordRpcEnabled: true,
  discordRpcMode: 'detailed',
};

function createSeedInstances(): Instance[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'inst-daily-fabric',
      name: 'Daily Driver',
      mcVersion: '1.21.4',
      loader: 'Fabric',
      loaderVersion: '0.16.10',
      ramMinMb: 2048,
      ramMaxMb: 4096,
      jvmArgs: DEFAULT_JVM_ARGS,
      gameDir: '~/.local/share/loser-launcher/instances/daily-driver',
      width: 1280,
      height: 720,
      lastPlayed: now,
      createdAt: '2026-11-12T18:20:00Z',
      modCount: 3,
      totalPlaytimeSecs: 51120,
    },
    {
      id: 'inst-bedwars-189',
      name: 'Bedwars Classic',
      mcVersion: '1.8.9',
      loader: 'Vanilla',
      loaderVersion: null,
      ramMinMb: 1024,
      ramMaxMb: 2048,
      jvmArgs: '-XX:+UseG1GC -Dsun.rmi.dgc.server.gcInterval=2147483646',
      gameDir: '~/.local/share/loser-launcher/instances/bedwars-classic',
      width: 1280,
      height: 720,
      lastPlayed: '2026-12-18T21:14:00Z',
      createdAt: '2026-10-04T09:00:00Z',
      modCount: 0,
      totalPlaytimeSecs: 147600,
    },
    {
      id: 'inst-perf-lab',
      name: 'Performance Lab',
      mcVersion: '1.21.1',
      loader: 'Fabric',
      loaderVersion: '0.16.9',
      ramMinMb: 2048,
      ramMaxMb: 6144,
      jvmArgs: DEFAULT_JVM_ARGS,
      gameDir: '~/.local/share/loser-launcher/instances/performance-lab',
      width: 1920,
      height: 1080,
      lastPlayed: null,
      createdAt: '2026-12-01T14:30:00Z',
      modCount: 2,
      totalPlaytimeSecs: 2700,
    },
  ];
}

function createSeedMods(): Record<string, InstalledMod[]> {
  return {
    'inst-daily-fabric': [
      {
        fileName: 'sodium-fabric-0.6.5+mc1.21.4.jar',
        enabled: true,
        sizeBytes: 1248392,
        displayName: 'sodium-fabric-0.6.5+mc1.21.4',
      },
      {
        fileName: 'lithium-fabric-0.14.7+mc1.21.4.jar',
        enabled: true,
        sizeBytes: 794112,
        displayName: 'lithium-fabric-0.14.7+mc1.21.4',
      },
      {
        fileName: 'fabric-api-0.114.0+1.21.4.jar',
        enabled: true,
        sizeBytes: 2158490,
        displayName: 'fabric-api-0.114.0+1.21.4',
      },
    ],
    'inst-perf-lab': [
      {
        fileName: 'sodium-fabric-0.6.0+mc1.21.1.jar',
        enabled: true,
        sizeBytes: 1184220,
        displayName: 'sodium-fabric-0.6.0+mc1.21.1',
      },
      {
        fileName: 'ferritecore-7.0.2-fabric.jar.disabled',
        enabled: false,
        sizeBytes: 126500,
        displayName: 'ferritecore-7.0.2-fabric',
      },
    ],
  };
}

function createSeedAccounts(): Account[] {
  return [
    {
      id: 'acc-offline-dev',
      username: 'LoserDev',
      uuid: '8c5a1f32-9b44-3e71-a1c8-5d9f44210b0e',
      accountType: 'Offline',
      isActive: true,
    },
  ];
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in restricted browsers
  }
}

function loadMockMods(): Record<string, InstalledMod[]> {
  return readStorage(STORAGE_KEYS.mods, createSeedMods());
}

function loadMockInstances(): Instance[] {
  const mods = loadMockMods();
  const seeds = createSeedInstances();
  const seedPlaytime = new Map(seeds.map((s) => [s.id, s.totalPlaytimeSecs ?? 0]));
  const instances = readStorage<Instance[]>(STORAGE_KEYS.instances, seeds);
  return instances.map((i) => ({
    ...i,
    modCount: (mods[i.id] ?? []).length,
    totalPlaytimeSecs: i.totalPlaytimeSecs ?? seedPlaytime.get(i.id) ?? 0,
  }));
}

function deterministicMockUuid(username: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  const input = `OfflinePlayer:${username}`;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    (h1 ^ 0x33333333).toString(16).padStart(8, '0') +
    (h2 ^ 0x88888888).toString(16).padStart(8, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-3${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const FALLBACK_VERSIONS: MinecraftVersionInfo[] = [
  { id: '1.21.11', versionType: 'release', url: '', releaseTime: '2026-11-18T12:00:00+00:00' },
  { id: '1.21.8', versionType: 'release', url: '', releaseTime: '2026-07-09T12:00:00+00:00' },
  { id: '1.21.4', versionType: 'release', url: '', releaseTime: '2024-12-03T10:12:57+00:00' },
  { id: '1.21.1', versionType: 'release', url: '', releaseTime: '2024-08-08T12:24:45+00:00' },
  { id: '1.20.4', versionType: 'release', url: '', releaseTime: '2023-12-07T12:56:20+00:00' },
  { id: '1.19.4', versionType: 'release', url: '', releaseTime: '2023-03-14T12:56:18+00:00' },
  { id: '1.16.5', versionType: 'release', url: '', releaseTime: '2021-01-14T16:05:32+00:00' },
  { id: '1.12.2', versionType: 'release', url: '', releaseTime: '2017-09-18T08:39:46+00:00' },
  { id: '1.8.9', versionType: 'release', url: '', releaseTime: '2015-12-03T09:24:39+00:00' },
  { id: '25w04a', versionType: 'snapshot', url: '', releaseTime: '2025-01-22T13:00:00+00:00' },
];

const FALLBACK_MODS: ModrinthModHit[] = [
  {
    projectId: 'AANobbMI',
    slug: 'sodium',
    title: 'Sodium',
    description: 'The fastest and most compatible rendering optimization mod for Minecraft.',
    author: 'jellysquid3',
    downloads: 94210000,
    iconUrl: null,
    categories: ['optimization', 'fabric'],
    versions: ['1.21.4', '1.21.1', '1.20.4'],
    latestVersion: '0.6.5',
  },
  {
    projectId: 'gvQqBUqZ',
    slug: 'lithium',
    title: 'Lithium',
    description: 'No-compromises game logic and server optimization mod.',
    author: 'jellysquid3',
    downloads: 52180000,
    iconUrl: null,
    categories: ['optimization', 'fabric'],
    versions: ['1.21.4', '1.21.1', '1.20.4'],
    latestVersion: '0.14.7',
  },
  {
    projectId: 'P7dR8mSH',
    slug: 'fabric-api',
    title: 'Fabric API',
    description: 'Lightweight and modular API providing common hooks and intercompatibility.',
    author: 'modmuss50',
    downloads: 138400000,
    iconUrl: null,
    categories: ['library', 'fabric'],
    versions: ['1.21.4', '1.21.1', '1.20.4', '1.19.4'],
    latestVersion: '0.114.0',
  },
  {
    projectId: 'uXXizFIs',
    slug: 'ferrite-core',
    title: 'FerriteCore',
    description: 'Memory usage optimizations that drastically cut RAM footprint.',
    author: 'malte0811',
    downloads: 46300000,
    iconUrl: null,
    categories: ['optimization', 'fabric'],
    versions: ['1.21.4', '1.21.1', '1.20.4'],
    latestVersion: '7.0.2',
  },
  {
    projectId: 'YL57xq9U',
    slug: 'iris',
    title: 'Iris Shaders',
    description: 'A modern shader pack loader for Minecraft intended to be compatible with OptiFine.',
    author: 'coderbot',
    downloads: 61800000,
    iconUrl: null,
    categories: ['optimization', 'decoration'],
    versions: ['1.21.4', '1.21.1', '1.20.4'],
    latestVersion: '1.8.4',
  },
  {
    projectId: 'mOgUt4GM',
    slug: 'modmenu',
    title: 'Mod Menu',
    description: 'Adds a mod menu to view the list of mods you have installed.',
    author: 'Prospector',
    downloads: 49200000,
    iconUrl: null,
    categories: ['utility', 'fabric'],
    versions: ['1.21.4', '1.21.1', '1.20.4'],
    latestVersion: '13.0.1',
  },
];

let mockLaunchState: LaunchState = {
  state: 'Idle',
  instanceId: null,
  message: null,
  exitCode: null,
};

let mockConsoleHistory: ConsoleLogEvent[] = [
  {
    instanceId: 'launcher',
    stream: 'launcher',
    level: 'INFO',
    line: '[Loser Launcher] Browser preview mode active — native Rust backend unavailable.',
    timestamp: new Date().toLocaleTimeString(),
  },
];

let mockJavaList: JavaInstallation[] = [
  {
    path: '/usr/lib/jvm/temurin-21-jre/bin/java',
    majorVersion: 21,
    versionString: '21.0.5+11',
    vendor: 'Eclipse Adoptium',
    isManaged: true,
  },
  {
    path: '/usr/lib/jvm/temurin-8-jre/bin/java',
    majorVersion: 8,
    versionString: '1.8.0_432',
    vendor: 'Eclipse Adoptium',
    isManaged: true,
  },
];

let mockTimers: number[] = [];

function clearMockTimers() {
  mockTimers.forEach((id) => window.clearTimeout(id));
  mockTimers = [];
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour12: false });
}

function inferJavaMajor(mcVersion: string): number {
  const parts = mcVersion.split('.').map((n) => parseInt(n, 10));
  if (parts[0] === 1 && (parts[1] ?? 0) <= 16) return 8;
  if (parts[0] === 1 && (parts[1] ?? 0) <= 20 && (parts[2] ?? 0) < 5) return 17;
  return 21;
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'instance'
  );
}

const MOCK_SIGNATURE_PACKS: SignaturePack[] = [
  {
    id: 'loser-pvp-1-8-9',
    name: 'Loser PvP 1.8.9',
    tag: 'Classic PvP',
    mcVersion: '1.8.9',
    loader: 'ornithe',
    recommendedRamMb: 2048,
    mods: [
      { slug: 'argentum', required: false },
      { slug: 'axolotlclient', required: true },
    ],
  },
  {
    id: 'loser-modern-pvp',
    name: 'Loser Modern PvP',
    tag: 'Modern PvP',
    mcVersion: '1.21.11',
    loader: 'fabric',
    recommendedRamMb: 3072,
    mods: [
      { slug: 'fabric-api', required: true },
      { slug: 'sodium', required: true },
      { slug: 'lithium', required: true },
      { slug: 'ferrite-core', required: true },
      { slug: 'immediatelyfast', required: false },
      { slug: 'entityculling', required: false },
      { slug: 'sodium-extra', required: false },
      { slug: 'axolotlclient', required: false },
    ],
  },
  {
    id: 'loser-smp-plus',
    name: 'Loser SMP+',
    tag: 'Friends SMP',
    mcVersion: '26.4.1',
    loader: 'fabric',
    recommendedRamMb: 4096,
    mods: [
      { slug: 'fabric-api', required: true },
      { slug: 'sodium', required: true },
      { slug: 'lithium', required: true },
      { slug: 'ferrite-core', required: true },
      { slug: 'iris', required: true },
      { slug: 'simple-voice-chat', required: true },
      { slug: 'sodium-extra', required: false },
      { slug: 'reeses-sodium-options', required: false },
      { slug: 'immediatelyfast', required: false },
      { slug: 'dynamic-fps', required: false },
      { slug: 'e4mc', required: false },
    ],
  },
  {
    id: 'loser-lite',
    name: 'Loser Lite',
    tag: 'Max FPS',
    mcVersion: '26.4.1',
    loader: 'fabric',
    recommendedRamMb: 2048,
    mods: [
      { slug: 'fabric-api', required: true },
      { slug: 'sodium', required: true },
      { slug: 'lithium', required: true },
      { slug: 'ferrite-core', required: true },
      { slug: 'sodium-extra', required: false },
      { slug: 'immediatelyfast', required: false },
      { slug: 'dynamic-fps', required: false },
    ],
  },
];

// ---------------------------------------------------------------------------
// Unified IPC API
// ---------------------------------------------------------------------------

export const api = {
  // App metadata
  async getAppVersion(): Promise<string> {
    if (!isTauriRuntime()) return APP_FALLBACK_VERSION;
    try {
      return await getVersion();
    } catch {
      return APP_FALLBACK_VERSION;
    }
  },

  // Instances
  async listInstances(): Promise<Instance[]> {
    if (isTauriRuntime()) return invoke<Instance[]>('list_instances');
    return loadMockInstances();
  },

  async createInstance(req: CreateInstanceRequest): Promise<Instance> {
    if (isTauriRuntime()) return invoke<Instance>('create_instance', { req });
    const list = loadMockInstances();
    const id = `inst-${Date.now()}`;
    const created: Instance = {
      id,
      name: req.name.trim(),
      mcVersion: req.mcVersion,
      loader: req.loader,
      loaderVersion: req.loader === 'Vanilla' ? null : req.loaderVersion,
      ramMinMb: req.ramMinMb,
      ramMaxMb: req.ramMaxMb,
      jvmArgs: req.jvmArgs,
      gameDir: `~/.local/share/loser-launcher/instances/${slugifyName(req.name)}`,
      width: req.width,
      height: req.height,
      lastPlayed: null,
      createdAt: new Date().toISOString(),
      modCount: 0,
      signaturePackId: req.signaturePackId ?? null,
      javaPathOverride: req.javaPathOverride?.trim() || null,
      quickConnectServer: req.quickConnectServer?.trim() || null,
    };
    list.unshift(created);
    writeStorage(STORAGE_KEYS.instances, list);
    return created;
  },

  async updateInstance(req: UpdateInstanceRequest): Promise<Instance> {
    if (isTauriRuntime()) return invoke<Instance>('update_instance', { req });
    const list = loadMockInstances();
    const idx = list.findIndex((i) => i.id === req.id);
    if (idx === -1) throw new Error('Instance not found');
    const updated: Instance = {
      ...list[idx],
      name: req.name.trim(),
      mcVersion: req.mcVersion,
      loader: req.loader,
      loaderVersion: req.loader === 'Vanilla' ? null : req.loaderVersion,
      ramMinMb: req.ramMinMb,
      ramMaxMb: req.ramMaxMb,
      jvmArgs: req.jvmArgs,
      width: req.width,
      height: req.height,
      javaPathOverride: req.javaPathOverride?.trim() || null,
      quickConnectServer: req.quickConnectServer?.trim() || null,
    };
    list[idx] = updated;
    writeStorage(STORAGE_KEYS.instances, list);
    return updated;
  },

  async deleteInstance(instanceId: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('delete_instance', { instanceId });
    const list = loadMockInstances().filter((i) => i.id !== instanceId);
    writeStorage(STORAGE_KEYS.instances, list);
    const mods = loadMockMods();
    delete mods[instanceId];
    writeStorage(STORAGE_KEYS.mods, mods);
  },

  async openInstanceFolder(instanceId: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('open_instance_folder', { instanceId });
    emitMockConsole({
      instanceId,
      stream: 'launcher',
      level: 'INFO',
      line: `[Mock] Would open gameDir for instance "${instanceId}" in your OS file manager.`,
      timestamp: nowTime(),
    });
  },

  async instanceDiskCleanup(instanceId: string, clean = false): Promise<InstanceDiskUsage> {
    if (isTauriRuntime()) {
      return invoke<InstanceDiskUsage>('instance_disk_cleanup', { instanceId, clean });
    }
    if (clean) {
      return {
        totalBytes: 184 * 1024 * 1024,
        cacheBytes: 0,
        logsBytes: 0,
        crashReportsBytes: 0,
        cleanedBytes: 14 * 1024 * 1024,
      };
    }
    return {
      totalBytes: 198 * 1024 * 1024,
      cacheBytes: 10 * 1024 * 1024,
      logsBytes: 3 * 1024 * 1024,
      crashReportsBytes: 1 * 1024 * 1024,
      cleanedBytes: 0,
    };
  },

  // Versions
  async getMinecraftVersions(): Promise<MinecraftVersionInfo[]> {
    if (isTauriRuntime()) return invoke<MinecraftVersionInfo[]>('get_minecraft_versions');
    try {
      const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      if (!res.ok) throw new Error('manifest fetch failed');
      const data = await res.json();
      return (data.versions as Array<Record<string, string>>).map((v) => ({
        id: v.id,
        versionType: v.type,
        url: v.url,
        releaseTime: v.releaseTime,
      }));
    } catch {
      return FALLBACK_VERSIONS;
    }
  },

  async getLoaderVersions(
    loader: ModLoaderKind,
    mcVersion: string
  ): Promise<LoaderVersionInfo[]> {
    if (loader === 'Vanilla') return [];
    if (isTauriRuntime()) {
      return invoke<LoaderVersionInfo[]>('get_loader_versions', { loader, mcVersion });
    }
    const candidates =
      loader === 'Ornithe'
        ? (() => {
            const trimmed = mcVersion.trim();
            const versions =
              trimmed.endsWith('-client') || trimmed.endsWith('-server')
                ? [trimmed]
                : [trimmed, `${trimmed}-client`];
            return versions.flatMap((v) => {
              const enc = encodeURIComponent(v);
              return [
                `https://meta.ornithemc.net/v3/versions/fabric-loader/${enc}`,
                `https://meta.ornithemc.net/v3/versions/gen2/fabric-loader/${enc}`,
                `https://meta.ornithemc.net/v3/versions/loader/${enc}`,
              ];
            });
          })()
        : [`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`];

    for (const endpoint of candidates) {
      try {
        const res = await fetch(endpoint);
        if (!res.ok) continue;
        const data = (await res.json()) as Array<{ loader: { version: string; stable: boolean } }>;
        if (Array.isArray(data) && data.length > 0) {
          return data.map((d) => ({ version: d.loader.version, stable: d.loader.stable }));
        }
      } catch {
        // Try next candidate
      }
    }
    return loader === 'Ornithe'
      ? [
          { version: '0.20.1', stable: true },
          { version: '0.19.4', stable: true },
        ]
      : [
          { version: '0.16.10', stable: true },
          { version: '0.16.9', stable: true },
          { version: '0.16.5', stable: true },
          { version: '0.15.11', stable: true },
        ];
  },

  // Launch & Console
  async launchInstance(instanceId: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('launch_instance', { instanceId });
    }
    clearMockTimers();
    const instances = loadMockInstances();
    const inst = instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('Instance not found');

    const account = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts()).find(
      (a) => a.isActive
    );
    const player = account?.username ?? 'LoserDev';
    const javaMajor = inferJavaMajor(inst.mcVersion);

    emitMockLaunch({
      state: 'Downloading',
      instanceId,
      message: `Preparing ${inst.name} (${inst.mcVersion})`,
      exitCode: null,
    });
    emitMockConsole({
      instanceId,
      stream: 'launcher',
      level: 'INFO',
      line: `[Loser Launcher] Launching "${inst.name}" — MC ${inst.mcVersion} (${inst.loader}) | Java ${javaMajor} | ${inst.ramMinMb}-${inst.ramMaxMb} MB`,
      timestamp: nowTime(),
    });

    const stages: Array<{
      delay: number;
      stage: string;
      current: number;
      total: number;
      file: string;
      bytes: number;
    }> = [
      {
        delay: 220,
        stage: 'Resolving version manifest',
        current: 1,
        total: 5,
        file: `${inst.mcVersion}.json`,
        bytes: 42_000,
      },
      {
        delay: 560,
        stage: 'Verifying client JAR (SHA-1)',
        current: 2,
        total: 5,
        file: `${inst.mcVersion}.jar`,
        bytes: 24_800_000,
      },
      {
        delay: 980,
        stage: 'Downloading libraries & natives',
        current: 3,
        total: 5,
        file: 'lwjgl-3.3.3-natives.jar',
        bytes: 18_420_000,
      },
      {
        delay: 1420,
        stage: 'Syncing asset index',
        current: 4,
        total: 5,
        file: 'minecraft/sounds/ambient/cave.ogg',
        bytes: 31_200_000,
      },
      {
        delay: 1850,
        stage: 'Ready',
        current: 5,
        total: 5,
        file: 'Complete',
        bytes: 31_200_000,
      },
    ];

    stages.forEach((s, idx) => {
      mockTimers.push(
        window.setTimeout(() => {
          emitMockDownload({
            instanceId,
            stage: s.stage,
            current: s.current,
            total: s.total,
            currentFile: s.file,
            bytesDownloaded: s.bytes,
            done: idx === stages.length - 1,
          });
          emitMockConsole({
            instanceId,
            stream: 'launcher',
            level: 'INFO',
            line: `[Downloader] ${s.stage}: ${s.file}`,
            timestamp: nowTime(),
          });
        }, s.delay)
      );
    });

    mockTimers.push(
      window.setTimeout(() => {
        inst.lastPlayed = new Date().toISOString();
        writeStorage(STORAGE_KEYS.instances, instances);
        emitMockLaunch({
          state: 'Running',
          instanceId,
          message: `Running ${inst.mcVersion} as ${player} (mock)`,
          exitCode: null,
        });
        emitMockConsole({
          instanceId,
          stream: 'stdout',
          level: 'INFO',
          line: `[${nowTime()}] [Render thread/INFO]: Environment: Environment[sessionHost=offline, name=LoserMock]`,
          timestamp: nowTime(),
        });
      }, 2100)
    );
  },

  async killInstance(): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('kill_instance');
    clearMockTimers();
    const id = mockLaunchState.instanceId ?? 'launcher';
    emitMockConsole({
      instanceId: id,
      stream: 'launcher',
      level: 'WARN',
      line: '[Loser Launcher] Process terminated by user.',
      timestamp: nowTime(),
    });
    emitMockLaunch({
      state: 'Idle',
      instanceId: null,
      message: 'Stopped by user',
      exitCode: 0,
    });
  },

  async getLaunchState(): Promise<LaunchState> {
    if (isTauriRuntime()) return invoke<LaunchState>('get_launch_state');
    return mockLaunchState;
  },

  async getConsoleHistory(): Promise<ConsoleLogEvent[]> {
    if (isTauriRuntime()) return invoke<ConsoleLogEvent[]>('get_console_history');
    return [...mockConsoleHistory];
  },

  async clearConsoleHistory(): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('clear_console_history');
    mockConsoleHistory = [];
  },

  async exportConsoleLogs(
    content: string,
    defaultFileName?: string
  ): Promise<ExportConsoleLogResult | null> {
    const redacted = redactConsoleText(content);
    const fileName = defaultFileName?.trim() || buildConsoleExportFilename();

    const triggerBrowserDownload = (): ExportConsoleLogResult => {
      const blob = new Blob([redacted], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      } finally {
        URL.revokeObjectURL(url);
      }
      return { savedPath: fileName, usedFallback: true };
    };

    if (isTauriRuntime()) {
      return invoke<ExportConsoleLogResult | null>('export_console_logs', {
        content: redacted,
        defaultFileName: fileName,
      });
    }

    return triggerBrowserDownload();
  },

  // Java Runtime Manager
  async detectJavaInstallations(): Promise<JavaInstallation[]> {
    if (isTauriRuntime()) return invoke<JavaInstallation[]>('detect_java_installations');
    return [...mockJavaList];
  },

  async validateJavaExecutable(path: string): Promise<JavaInstallation> {
    if (isTauriRuntime()) {
      return invoke<JavaInstallation>('validate_java_executable', { path });
    }
    const trimmed = path.trim();
    if (!trimmed) throw new Error('Java executable path cannot be empty.');
    const found = mockJavaList.find((j) => j.path === trimmed);
    if (found) return found;
    return {
      path: trimmed,
      majorVersion: 21,
      versionString: '21.0.5',
      vendor: 'Java Runtime',
      isManaged: false,
    };
  },

  async pickJavaExecutable(): Promise<string | null> {
    if (isTauriRuntime()) return invoke<string | null>('pick_java_executable');
    return null;
  },

  async downloadJavaRuntime(majorVersion: number): Promise<JavaInstallation> {
    if (isTauriRuntime()) {
      return invoke<JavaInstallation>('download_java_runtime', { majorVersion });
    }
    await new Promise((r) => setTimeout(r, 500));
    const existing = mockJavaList.find((j) => j.majorVersion === majorVersion);
    if (existing) return existing;
    const added: JavaInstallation = {
      path: `/usr/lib/jvm/temurin-${majorVersion}-jre/bin/java`,
      majorVersion,
      versionString: majorVersion === 8 ? '1.8.0_432' : `${majorVersion}.0.2+9`,
      vendor: 'Eclipse Adoptium',
      isManaged: true,
    };
    mockJavaList = [...mockJavaList, added].sort((a, b) => b.majorVersion - a.majorVersion);
    return added;
  },

  // Accounts & Auth
  async getAccounts(): Promise<Account[]> {
    if (isTauriRuntime()) return invoke<Account[]>('get_accounts');
    return readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts());
  },

  async createOfflineAccount(username: string): Promise<Account> {
    if (isTauriRuntime()) return invoke<Account>('create_offline_account', { username });
    const trimmed = username.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
      throw new Error('Username must be 3–16 letters, numbers, or underscores.');
    }
    const list = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts()).map((a) => ({
      ...a,
      isActive: false,
    }));
    const created: Account = {
      id: `acc-${Date.now()}`,
      username: trimmed,
      uuid: deterministicMockUuid(trimmed),
      accountType: 'Offline',
      isActive: true,
    };
    list.push(created);
    writeStorage(STORAGE_KEYS.accounts, list);
    return created;
  },

  async setActiveAccount(accountId: string): Promise<Account> {
    if (isTauriRuntime()) return invoke<Account>('set_active_account', { accountId });
    const list = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts());
    const found = list.find((a) => a.id === accountId);
    if (!found) throw new Error('Account not found');
    const updated = list.map((a) => ({ ...a, isActive: a.id === accountId }));
    writeStorage(STORAGE_KEYS.accounts, updated);
    return { ...found, isActive: true };
  },

  async removeAccount(accountId: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('remove_account', { accountId });
    let list = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts()).filter(
      (a) => a.id !== accountId
    );
    if (list.length > 0 && !list.some((a) => a.isActive)) {
      list = list.map((a, idx) => ({ ...a, isActive: idx === 0 }));
    }
    writeStorage(STORAGE_KEYS.accounts, list);
  },

  async startMsLogin(): Promise<DeviceCodePrompt> {
    if (isTauriRuntime()) return invoke<DeviceCodePrompt>('start_ms_login');
    if (mockMsLoginTimer !== null) {
      window.clearTimeout(mockMsLoginTimer);
      mockMsLoginTimer = null;
    }
    mockMsLoginTimer = window.setTimeout(() => {
      mockMsLoginTimer = null;
      const list = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts());
      const msUuid = '853c80ef-3c37-49fd-aa49-938b674adae6';
      const existing = list.find((a) => a.id === msUuid);
      const nextAccount: Account = {
        id: msUuid,
        username: 'NaiiJea',
        uuid: msUuid,
        accountType: 'Microsoft',
        isActive: true,
      };
      const updated = existing
        ? list.map((a) => ({ ...a, isActive: a.id === msUuid }))
        : [...list.map((a) => ({ ...a, isActive: false })), nextAccount];
      writeStorage(STORAGE_KEYS.accounts, updated);
      emitMockMsComplete(nextAccount);
    }, 3500);

    return {
      userCode: 'L0SR-7K9M',
      verificationUri: 'https://www.microsoft.com/link',
      expiresIn: 900,
      message: 'To sign in, open https://www.microsoft.com/link and enter the code L0SR-7K9M.',
    };
  },

  async cancelMsLogin(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke<void>('cancel_ms_login');
      return;
    }
    if (mockMsLoginTimer !== null) {
      window.clearTimeout(mockMsLoginTimer);
      mockMsLoginTimer = null;
    }
  },

  async refreshActiveAccount(): Promise<Account> {
    if (isTauriRuntime()) return invoke<Account>('refresh_active_account');
    const list = readStorage<Account[]>(STORAGE_KEYS.accounts, createSeedAccounts());
    const active = list.find((a) => a.isActive) ?? list[0];
    if (!active) throw new Error('No active account');
    await new Promise((r) => setTimeout(r, 350));
    return active;
  },

  async openExternalUrl(url: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('open_external_url', { url });
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  // Modrinth
  async searchModrinthMods(params: {
    query: string;
    mcVersion: string;
    loader: string;
    category?: string;
    sort?: string;
    limit?: number;
    offset?: number;
  }): Promise<ModrinthSearchResponse> {
    if (isTauriRuntime()) {
      return invoke<ModrinthSearchResponse>('search_modrinth_mods', {
        query: params.query,
        mcVersion: params.mcVersion,
        loader: params.loader,
        category: params.category ?? null,
        sort: params.sort ?? 'relevance',
        limit: params.limit ?? 20,
        offset: params.offset ?? 0,
      });
    }
    try {
      const facets: string[][] = [['project_type:mod']];
      if (params.mcVersion) facets.push([`versions:${params.mcVersion}`]);
      if (params.loader && params.loader.toLowerCase() !== 'vanilla') {
        facets.push([`categories:${params.loader.toLowerCase()}`]);
      }
      if (params.category) facets.push([`categories:${params.category}`]);

      const url = new URL('https://api.modrinth.com/v2/search');
      url.searchParams.set('query', params.query);
      url.searchParams.set('facets', JSON.stringify(facets));
      url.searchParams.set('index', params.sort ?? 'relevance');
      url.searchParams.set('limit', String(params.limit ?? 20));
      url.searchParams.set('offset', String(params.offset ?? 0));

      const res = await fetch(url.toString());
      if (!res.ok) throw new Error('modrinth search failed');
      const data = await res.json();
      return {
        hits: (data.hits as Array<Record<string, unknown>>).map((h) => ({
          projectId: String(h.project_id ?? ''),
          slug: String(h.slug ?? ''),
          title: String(h.title ?? ''),
          description: String(h.description ?? ''),
          author: String(h.author ?? ''),
          downloads: Number(h.downloads ?? 0),
          iconUrl: (h.icon_url as string | null) ?? null,
          categories: Array.isArray(h.categories) ? (h.categories as string[]) : [],
          versions: Array.isArray(h.versions) ? (h.versions as string[]) : [],
          latestVersion: (h.latest_version as string | null) ?? null,
        })),
        totalHits: Number(data.total_hits ?? 0),
        offset: Number(data.offset ?? 0),
        limit: Number(data.limit ?? 20),
      };
    } catch {
      const q = params.query.toLowerCase();
      const filtered = FALLBACK_MODS.filter(
        (m) =>
          !q ||
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
      );
      return { hits: filtered, totalHits: filtered.length, offset: 0, limit: 20 };
    }
  },

  async installModrinthMod(
    instanceId: string,
    projectId: string,
    overrides?: { mcVersion?: string; loader?: string }
  ): Promise<InstalledMod> {
    if (isTauriRuntime()) {
      return invoke<InstalledMod>('install_modrinth_mod', {
        instanceId,
        projectId,
        mcVersionOverride: overrides?.mcVersion ?? null,
        loaderOverride: overrides?.loader ?? null,
      });
    }
    const mods = loadMockMods();
    const list = mods[instanceId] ?? [];
    const fallback = FALLBACK_MODS.find((m) => m.projectId === projectId || m.slug === projectId);
    const fileName = `${fallback?.slug ?? projectId}-mock.jar`;
    const existing = list.find((m) => m.fileName === fileName);
    if (existing) return existing;
    const added: InstalledMod = {
      fileName,
      enabled: true,
      sizeBytes: 512_000,
      displayName: fallback?.slug ?? projectId,
    };
    mods[instanceId] = [...list, added];
    writeStorage(STORAGE_KEYS.mods, mods);
    return added;
  },

  async listInstanceMods(instanceId: string): Promise<InstalledMod[]> {
    if (isTauriRuntime()) return invoke<InstalledMod[]>('list_instance_mods', { instanceId });
    return loadMockMods()[instanceId] ?? [];
  },

  async toggleInstanceMod(
    instanceId: string,
    fileName: string,
    enabled: boolean
  ): Promise<InstalledMod> {
    if (isTauriRuntime()) {
      return invoke<InstalledMod>('toggle_instance_mod', { instanceId, fileName, enabled });
    }
    const mods = loadMockMods();
    const list = mods[instanceId] ?? [];
    const idx = list.findIndex((m) => m.fileName === fileName);
    if (idx === -1) throw new Error('Mod not found');
    const base = fileName.replace(/\.disabled$/, '');
    const nextFileName = enabled ? base : `${base}.disabled`;
    const updated: InstalledMod = {
      ...list[idx],
      fileName: nextFileName,
      enabled,
    };
    list[idx] = updated;
    mods[instanceId] = list;
    writeStorage(STORAGE_KEYS.mods, mods);
    return updated;
  },

  async deleteInstanceMod(instanceId: string, fileName: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_instance_mod', { instanceId, fileName });
    }
    const mods = loadMockMods();
    mods[instanceId] = (mods[instanceId] ?? []).filter((m) => m.fileName !== fileName);
    writeStorage(STORAGE_KEYS.mods, mods);
  },

  // Settings
  async getSettings(): Promise<LauncherSettings> {
    if (isTauriRuntime()) {
      const loaded = await invoke<LauncherSettings>('get_settings');
      const mode: DiscordRpcMode =
        loaded.discordRpcMode ?? (loaded.discordRpcEnabled === false ? 'off' : 'detailed');
      return {
        ...DEFAULT_SETTINGS,
        ...loaded,
        discordRpcMode: mode,
        discordRpcEnabled: mode !== 'off',
      };
    }
    const stored = readStorage<Partial<LauncherSettings>>(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    const mode: DiscordRpcMode =
      stored.discordRpcMode ?? (stored.discordRpcEnabled === false ? 'off' : 'detailed');
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      discordRpcMode: mode,
      discordRpcEnabled: mode !== 'off',
    };
  },

  async saveSettings(settings: LauncherSettings): Promise<LauncherSettings> {
    if (isTauriRuntime()) return invoke<LauncherSettings>('save_settings', { settings });
    const mode: DiscordRpcMode =
      settings.discordRpcMode ?? (settings.discordRpcEnabled ? 'detailed' : 'off');
    const sanitized: LauncherSettings = {
      defaultRamMinMb: Math.max(512, Math.min(32768, settings.defaultRamMinMb)),
      defaultRamMaxMb: Math.max(
        Math.max(512, Math.min(32768, settings.defaultRamMinMb)),
        Math.min(32768, settings.defaultRamMaxMb)
      ),
      defaultJvmArgs: settings.defaultJvmArgs.trim(),
      maxConcurrentDownloads: Math.max(2, Math.min(32, settings.maxConcurrentDownloads)),
      javaPathOverride: settings.javaPathOverride?.trim() || null,
      discordRpcEnabled: mode !== 'off',
      discordRpcMode: mode,
    };
    writeStorage(STORAGE_KEYS.settings, sanitized);
    emitMockDiscordRpc({
      mode,
      enabled: mode !== 'off',
      connected: false,
      presence: mode === 'off' ? 'Off' : 'In Launcher',
      lastError: null,
    });
    return sanitized;
  },

  // Discord Rich Presence
  async getDiscordRpcStatus(): Promise<DiscordRpcStatus> {
    if (isTauriRuntime()) return invoke<DiscordRpcStatus>('get_discord_rpc_status');
    const stored = readStorage<Partial<LauncherSettings>>(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    const mode: DiscordRpcMode =
      stored.discordRpcMode ?? (stored.discordRpcEnabled === false ? 'off' : 'detailed');
    return {
      mode,
      enabled: mode !== 'off',
      connected: false,
      presence: mode === 'off' ? 'Off' : 'In Launcher',
      lastError: null,
    };
  },

  async setDiscordRpcMode(mode: DiscordRpcMode): Promise<DiscordRpcStatus> {
    if (isTauriRuntime()) {
      return invoke<DiscordRpcStatus>('set_discord_rpc_mode', { mode });
    }
    const stored = readStorage<Partial<LauncherSettings>>(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    const updated: LauncherSettings = {
      ...DEFAULT_SETTINGS,
      ...stored,
      discordRpcMode: mode,
      discordRpcEnabled: mode !== 'off',
    };
    writeStorage(STORAGE_KEYS.settings, updated);
    const status: DiscordRpcStatus = {
      mode,
      enabled: mode !== 'off',
      connected: false,
      presence: mode === 'off' ? 'Off' : 'In Launcher',
      lastError: null,
    };
    emitMockDiscordRpc(status);
    return status;
  },

  async setDiscordRpcEnabled(enabled: boolean): Promise<DiscordRpcStatus> {
    if (isTauriRuntime()) {
      return invoke<DiscordRpcStatus>('set_discord_rpc_enabled', { enabled });
    }
    return this.setDiscordRpcMode(enabled ? 'detailed' : 'off');
  },

  async onDiscordRpcStatus(cb: EventCallback<DiscordRpcStatus>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<DiscordRpcStatus>('discord-rpc-status', (ev) => cb(ev.payload));
    }
    mockListeners.discordRpc.add(cb);
    return () => {
      mockListeners.discordRpc.delete(cb);
    };
  },

  // Event Subscriptions
  async onDownloadProgress(cb: EventCallback<DownloadProgressEvent>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<DownloadProgressEvent>('download-progress', (ev) => cb(ev.payload));
    }
    mockListeners.download.add(cb);
    return () => {
      mockListeners.download.delete(cb);
    };
  },

  async onConsoleLog(cb: EventCallback<ConsoleLogEvent>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<ConsoleLogEvent>('console-log', (ev) => cb(ev.payload));
    }
    mockListeners.console.add(cb);
    return () => {
      mockListeners.console.delete(cb);
    };
  },

  async onLaunchState(cb: EventCallback<LaunchState>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<LaunchState>('launch-state', (ev) => cb(ev.payload));
    }
    mockListeners.launch.add(cb);
    return () => {
      mockListeners.launch.delete(cb);
    };
  },

  async onMsAuthComplete(cb: EventCallback<Account>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<Account>('auth:ms-complete', (ev) => cb(ev.payload));
    }
    mockListeners.msComplete.add(cb);
    return () => {
      mockListeners.msComplete.delete(cb);
    };
  },

  async onMsAuthError(cb: EventCallback<MsAuthErrorEvent>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<MsAuthErrorEvent>('auth:ms-error', (ev) => cb(ev.payload));
    }
    mockListeners.msError.add(cb);
    return () => {
      mockListeners.msError.delete(cb);
    };
  },

  // Signature Packs
  async getSignaturePacks(): Promise<SignaturePack[]> {
    if (isTauriRuntime()) return invoke<SignaturePack[]>('get_signature_packs');
    return MOCK_SIGNATURE_PACKS;
  },

  async installSignaturePack(
    packId: string,
    includeOptional: boolean
  ): Promise<InstallSignaturePackResult> {
    if (isTauriRuntime()) {
      return invoke<InstallSignaturePackResult>('install_signature_pack', {
        packId,
        includeOptional,
      });
    }
    const pack = MOCK_SIGNATURE_PACKS.find((p) => p.id === packId);
    if (!pack) throw new Error(`Signature pack '${packId}' not found`);

    const chosen = pack.mods.filter((m) => m.required || includeOptional);
    const total = chosen.length;
    const installedMods: InstalledMod[] = [];

    for (let i = 0; i < total; i++) {
      const mod = chosen[i];
      const current = i + 1;
      const percent = Math.min(99, Math.round((current / Math.max(1, total)) * 100));
      emitMockSignatureProgress({
        packId,
        step: `Downloading ${mod.slug} ${current}/${total}`,
        current,
        total,
        percent,
        done: false,
      });
      await new Promise((r) => setTimeout(r, 220));
      installedMods.push({
        fileName: `${mod.slug}-${pack.mcVersion}.jar`,
        enabled: true,
        sizeBytes: 640_000 + i * 180_000,
        displayName: mod.slug,
      });
    }

    const instances = loadMockInstances();
    const existingIdx = instances.findIndex((i) => i.signaturePackId === pack.id);
    const loaderCap = (pack.loader.charAt(0).toUpperCase() +
      pack.loader.slice(1).toLowerCase()) as ModLoaderKind;
    let instance: Instance;

    if (existingIdx !== -1) {
      instance = {
        ...instances[existingIdx],
        modCount: installedMods.length,
      };
      instances[existingIdx] = instance;
    } else {
      instance = {
        id: `inst-pack-${pack.id}`,
        name: pack.name,
        mcVersion: pack.mcVersion,
        loader: loaderCap,
        loaderVersion: loaderCap === 'Ornithe' ? '0.20.1' : '0.16.10',
        ramMinMb: Math.max(1024, Math.floor(pack.recommendedRamMb / 2)),
        ramMaxMb: pack.recommendedRamMb,
        jvmArgs: DEFAULT_JVM_ARGS,
        gameDir: `~/.local/share/loser-launcher/instances/${pack.id}`,
        width: 1280,
        height: 720,
        lastPlayed: null,
        createdAt: new Date().toISOString(),
        modCount: installedMods.length,
        signaturePackId: pack.id,
      };
      instances.unshift(instance);
    }

    writeStorage(STORAGE_KEYS.instances, instances);
    const modsMap = loadMockMods();
    modsMap[instance.id] = installedMods;
    writeStorage(STORAGE_KEYS.mods, modsMap);

    emitMockSignatureProgress({
      packId,
      step: 'Ready',
      current: total,
      total,
      percent: 100,
      done: true,
    });

    return { instance, installedMods, skippedOptional: [] };
  },

  async onSignatureProgress(cb: EventCallback<SignatureProgressEvent>): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<SignatureProgressEvent>('signature:progress', (ev) => cb(ev.payload));
    }
    mockListeners.signatureProgress.add(cb);
    return () => {
      mockListeners.signatureProgress.delete(cb);
    };
  },

  // Window Chrome Controls (no-op in browser preview)
  async minimizeWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await getCurrentWindow().minimize().catch(() => {});
    }
  },

  async toggleMaximizeWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await getCurrentWindow().toggleMaximize().catch(() => {});
    }
  },

  async closeWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await getCurrentWindow().close().catch(() => {});
    }
  },
};

export function formatPlaytime(secs?: number): string {
  const s = secs ?? 0;
  if (s < 60) return '0m';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}
