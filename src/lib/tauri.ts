import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  Account,
  ApplySkinResult,
  BedrockStatus,
  ColorTheme,
  ConsoleLogEvent,
  ContentPackItem,
  ContentPackKind,
  CreateInstanceRequest,
  DeviceCodePrompt,
  DownloadProgressEvent,
  FabricLoaderVersion,
  InstalledMod,
  Instance,
  JavaInstallation,
  LauncherSettings,
  LaunchState,
  InstallSignaturePackResult,
  MinecraftVersionInfo,
  ModLoaderKind,
  ModrinthModHit,
  ModrinthSearchResponse,
  MsAuthErrorEvent,
  SavedSkin,
  ScreenshotItem,
  ServerStatus,
  SignaturePack,
  SignatureProgressEvent,
  UiStyle,
  UpdateInstanceRequest,
} from '../types/launcher';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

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
} = {
  download: new Set(),
  console: new Set(),
  launch: new Set(),
  msComplete: new Set(),
  msError: new Set(),
  signatureProgress: new Set(),
};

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
  skins: 'loser_launcher_mock_skins_v1',
  contentPacks: 'loser_launcher_mock_content_packs_v1',
};

const DEFAULT_JVM_ARGS =
  '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC';

const DEFAULT_SETTINGS: LauncherSettings = {
  defaultRamMinMb: 2048,
  defaultRamMaxMb: 4096,
  defaultJvmArgs: DEFAULT_JVM_ARGS,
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
      jvmArgs: '-XX:+UseConcMarkSweepGC -XX:+CMSIncrementalMode',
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
      { fileName: 'sodium-fabric-0.6.5+mc1.21.4.jar', enabled: true, sizeBytes: 1248392, displayName: 'sodium-fabric-0.6.5+mc1.21.4' },
      { fileName: 'lithium-fabric-0.14.7+mc1.21.4.jar', enabled: true, sizeBytes: 794112, displayName: 'lithium-fabric-0.14.7+mc1.21.4' },
      { fileName: 'fabric-api-0.114.0+1.21.4.jar', enabled: true, sizeBytes: 2158490, displayName: 'fabric-api-0.114.0+1.21.4' },
    ],
    'inst-perf-lab': [
      { fileName: 'sodium-fabric-0.6.0+mc1.21.1.jar', enabled: true, sizeBytes: 1184220, displayName: 'sodium-fabric-0.6.0+mc1.21.1' },
      { fileName: 'ferritecore-7.0.2-fabric.jar.disabled', enabled: false, sizeBytes: 126500, displayName: 'ferritecore-7.0.2-fabric' },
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
  // Simple deterministic UUID-formatted hash for offline mock preview (Rust backend uses exact MD5 UUIDv3)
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
    line: '[Loser Launcher] Browser mock mode active — native Rust backend unavailable in standard browser.',
    timestamp: new Date().toLocaleTimeString(),
  },
];

let mockJavaList: JavaInstallation[] = [
  {
    path: '/usr/lib/jvm/temurin-21-jdk/bin/java',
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
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'instance';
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
      { slug: 'osl', required: true },
      { slug: 'moehreag-legacy-lwjgl3', required: true },
      { slug: 'argentum', required: true },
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

  async getFabricVersions(mcVersion: string): Promise<FabricLoaderVersion[]> {
    if (isTauriRuntime()) return invoke<FabricLoaderVersion[]>('get_fabric_versions', { mcVersion });
    try {
      const res = await fetch(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`
      );
      if (!res.ok) throw new Error('fabric fetch failed');
      const data = (await res.json()) as Array<{ loader: { version: string; stable: boolean } }>;
      return data.map((d) => ({ version: d.loader.version, stable: d.loader.stable }));
    } catch {
      return [
        { version: '0.16.10', stable: true },
        { version: '0.16.9', stable: true },
        { version: '0.16.5', stable: true },
        { version: '0.15.11', stable: true },
      ];
    }
  },

  // Launch & Console
  async launchInstance(instanceId: string, quickJoinServer?: string | null): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('launch_instance', {
        instanceId,
        quickJoinServer: quickJoinServer ?? null,
      });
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
    const joinSuffix = quickJoinServer ? ` | Quick-Join: ${quickJoinServer}` : '';
    emitMockConsole({
      instanceId,
      stream: 'launcher',
      level: 'INFO',
      line: `[Loser Launcher] Launching "${inst.name}" — MC ${inst.mcVersion} (${inst.loader}) | Java ${javaMajor} | ${inst.ramMinMb}-${inst.ramMaxMb} MB${joinSuffix}`,
      timestamp: nowTime(),
    });

    const stages: Array<{ delay: number; stage: string; current: number; total: number; file: string; bytes: number }> = [
      { delay: 220, stage: 'Resolving version manifest', current: 1, total: 5, file: `${inst.mcVersion}.json`, bytes: 42_000 },
      { delay: 560, stage: 'Verifying client JAR (SHA-1)', current: 2, total: 5, file: `${inst.mcVersion}.jar`, bytes: 24_800_000 },
      { delay: 980, stage: 'Downloading libraries & natives', current: 3, total: 5, file: 'lwjgl-3.3.3-natives.jar', bytes: 18_420_000 },
      { delay: 1420, stage: 'Syncing asset index', current: 4, total: 5, file: 'minecraft/sounds/ambient/cave.ogg', bytes: 31_200_000 },
      { delay: 1850, stage: 'Ready', current: 5, total: 5, file: 'Complete', bytes: 31_200_000 },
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

    const gameLogs: Array<{ delay: number; level: 'INFO' | 'WARN'; line: string }> = [
      { delay: 2550, level: 'INFO', line: `[${nowTime()}] [Render thread/INFO]: Setting user: ${player}` },
      { delay: 2950, level: 'INFO', line: `[${nowTime()}] [Render thread/INFO]: Backend library: LWJGL version 3.3.3-snapshot` },
      { delay: 3350, level: 'WARN', line: `[${nowTime()}] [Render thread/WARN]: Running in browser mock mode — no actual JVM was harmed.` },
      { delay: 3800, level: 'INFO', line: `[${nowTime()}] [Render thread/INFO]: Sound engine started. (OpenAL Soft)` },
      { delay: 4250, level: 'INFO', line: `[${nowTime()}] [Render thread/INFO]: Created: 1024x512x4 minecraft:textures/atlas/blocks.png-atlas` },
    ];

    gameLogs.forEach((l) => {
      mockTimers.push(
        window.setTimeout(() => {
          emitMockConsole({
            instanceId,
            stream: 'stdout',
            level: l.level,
            line: l.line,
            timestamp: nowTime(),
          });
        }, l.delay)
      );
    });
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

  // Java Runtime Manager
  async detectJavaInstallations(): Promise<JavaInstallation[]> {
    if (isTauriRuntime()) return invoke<JavaInstallation[]>('detect_java_installations');
    return [...mockJavaList];
  },

  async downloadJavaRuntime(majorVersion: number): Promise<JavaInstallation> {
    if (isTauriRuntime()) {
      return invoke<JavaInstallation>('download_java_runtime', { majorVersion });
    }
    emitMockConsole({
      instanceId: 'launcher',
      stream: 'launcher',
      level: 'INFO',
      line: `[Java Manager] Downloading Eclipse Temurin JRE ${majorVersion} (mock)...`,
      timestamp: nowTime(),
    });
    await new Promise((r) => setTimeout(r, 700));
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

  // Accounts & Auth (powered by portablemc::msa in native builds)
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
    // Simulate background Microsoft Device Code completion after ~3.5s in browser preview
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
    if (isTauriRuntime()) return invoke<void>('cancel_ms_login');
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

  async installModrinthMod(instanceId: string, projectId: string): Promise<InstalledMod> {
    if (isTauriRuntime()) {
      return invoke<InstalledMod>('install_modrinth_mod', { instanceId, projectId });
    }
    const mods = loadMockMods();
    const list = mods[instanceId] ?? [];
    const fallback = FALLBACK_MODS.find((m) => m.projectId === projectId);
    const fileName = `${fallback?.slug ?? projectId}-mock.jar`;
    if (list.some((m) => m.fileName === fileName)) {
      return list.find((m) => m.fileName === fileName)!;
    }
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

  // Settings & Server Status
  async getSettings(): Promise<LauncherSettings> {
    if (isTauriRuntime()) {
      const loaded = await invoke<LauncherSettings>('get_settings');
      const merged = { ...DEFAULT_SETTINGS, ...loaded };
      applyThemeAttributes(merged.colorTheme, merged.uiStyle);
      return merged;
    }
    const merged = { ...DEFAULT_SETTINGS, ...readStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS) };
    applyThemeAttributes(merged.colorTheme, merged.uiStyle);
    return merged;
  },

  async saveSettings(settings: LauncherSettings): Promise<LauncherSettings> {
    applyThemeAttributes(settings.colorTheme, settings.uiStyle);
    if (isTauriRuntime()) return invoke<LauncherSettings>('save_settings', { settings });
    writeStorage(STORAGE_KEYS.settings, settings);
    return settings;
  },

  async pickBackgroundImage(): Promise<string | null> {
    if (isTauriRuntime()) return invoke<string | null>('pick_background_image');
    return null;
  },

  async fetchServerStatus(ip: string): Promise<ServerStatus> {
    if (isTauriRuntime()) return invoke<ServerStatus>('fetch_server_status', { ip });
    const cleaned = ip.trim();
    if (!cleaned) {
      return {
        ip: '',
        online: false,
        hostname: null,
        motd: 'Enter a server address',
        playersOnline: 0,
        playersMax: 0,
        version: null,
        icon: null,
      };
    }
    try {
      const res = await fetch(`https://api.mcsrvstat.us/3/${encodeURIComponent(cleaned)}`);
      if (!res.ok) throw new Error('status fetch failed');
      const data = await res.json();
      const motdLines = Array.isArray(data?.motd?.clean) ? (data.motd.clean as string[]) : [];
      return {
        ip: cleaned,
        online: Boolean(data.online),
        hostname: (data.hostname as string | null) ?? cleaned,
        motd: motdLines.join(' ').trim() || null,
        playersOnline: Number(data?.players?.online ?? 0),
        playersMax: Number(data?.players?.max ?? 0),
        version: (data.version as string | null) ?? null,
        icon: (data.icon as string | null) ?? null,
      };
    } catch {
      return {
        ip: cleaned,
        online: true,
        hostname: cleaned,
        motd: 'Offline preview fallback — live query blocked in this sandbox',
        playersOnline: 42069,
        playersMax: 200000,
        version: '1.8.x – 1.21.x',
        icon: null,
      };
    }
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

  // Signature Packs (curated 1-click client packs)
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
      await new Promise((r) => setTimeout(r, 260));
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

  // Windows 11 Bedrock Edition
  async getBedrockStatus(): Promise<BedrockStatus> {
    if (isTauriRuntime()) return invoke<BedrockStatus>('get_bedrock_status');
    return {
      available: true,
      comMojangPath: '%LOCALAPPDATA%\\Packages\\Microsoft.MinecraftUWP_8wekyb3d8bbwe\\LocalState\\games\\com.mojang',
    };
  },

  async launchBedrock(): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('launch_bedrock');
    emitMockConsole({
      instanceId: 'bedrock',
      stream: 'launcher',
      level: 'INFO',
      line: '[Bedrock] Would launch minecraft:// protocol URI (mock)',
      timestamp: nowTime(),
    });
  },

  async launchBedrockServer(name: string, ip: string, port: number): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('launch_bedrock_server', { name, ip, port });
    emitMockConsole({
      instanceId: 'bedrock',
      stream: 'launcher',
      level: 'INFO',
      line: `[Bedrock] Quick-join minecraft://?addExternalServer=${name}|${ip}:${port} (mock)`,
      timestamp: nowTime(),
    });
  },

  async openBedrockFolder(): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('open_bedrock_folder');
    emitMockConsole({
      instanceId: 'bedrock',
      stream: 'launcher',
      level: 'INFO',
      line: '[Bedrock] Would open com.mojang folder in Explorer (mock)',
      timestamp: nowTime(),
    });
  },

  // Resource Packs & Shaders
  async listContentPacks(instanceId: string, kind: ContentPackKind): Promise<ContentPackItem[]> {
    if (isTauriRuntime()) {
      return invoke<ContentPackItem[]>('list_content_packs', { instanceId, kind });
    }
    const all = readStorage<Record<string, ContentPackItem[]>>(STORAGE_KEYS.contentPacks, {
      'inst-daily-fabric:resourcepacks': [
        { fileName: 'VanillaTweaks-1.21.zip', isDir: false, sizeBytes: 2_840_000 },
        { fileName: 'Faithful32x.zip', isDir: false, sizeBytes: 14_200_000 },
      ],
      'inst-daily-fabric:shaderpacks': [
        { fileName: 'ComplementaryReimagined_r5.3.zip', isDir: false, sizeBytes: 482_000 },
        { fileName: 'BSL_v8.4.zip', isDir: false, sizeBytes: 1_120_000 },
      ],
      'inst-bedwars-189:resourcepacks': [
        { fileName: 'Nebula-16x-PvP.zip', isDir: false, sizeBytes: 8_910_000 },
      ],
    });
    return all[`${instanceId}:${kind}`] ?? [];
  },

  async importContentPack(
    instanceId: string,
    kind: ContentPackKind,
    sourcePath?: string | null,
    mockFileName?: string
  ): Promise<ContentPackItem | null> {
    if (isTauriRuntime()) {
      return invoke<ContentPackItem | null>('import_content_pack', {
        instanceId,
        kind,
        sourcePath: sourcePath ?? null,
      });
    }
    if (!mockFileName) return null;
    const key = `${instanceId}:${kind}`;
    const all = readStorage<Record<string, ContentPackItem[]>>(STORAGE_KEYS.contentPacks, {});
    const list = all[key] ?? [];
    const item: ContentPackItem = {
      fileName: mockFileName,
      isDir: false,
      sizeBytes: 1_250_000,
    };
    all[key] = [...list.filter((i) => i.fileName !== item.fileName), item];
    writeStorage(STORAGE_KEYS.contentPacks, all);
    return item;
  },

  async deleteContentPack(
    instanceId: string,
    kind: ContentPackKind,
    fileName: string
  ): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_content_pack', { instanceId, kind, fileName });
    }
    const key = `${instanceId}:${kind}`;
    const all = readStorage<Record<string, ContentPackItem[]>>(STORAGE_KEYS.contentPacks, {});
    all[key] = (all[key] ?? []).filter((i) => i.fileName !== fileName);
    writeStorage(STORAGE_KEYS.contentPacks, all);
  },

  async openContentFolder(instanceId: string, kind: ContentPackKind): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('open_content_folder', { instanceId, kind });
    }
    emitMockConsole({
      instanceId,
      stream: 'launcher',
      level: 'INFO',
      line: `[Mock] Would open ${kind}/ folder for ${instanceId}.`,
      timestamp: nowTime(),
    });
  },

  // 3D Skin Wardrobe
  async listSavedSkins(): Promise<SavedSkin[]> {
    if (isTauriRuntime()) return invoke<SavedSkin[]>('list_saved_skins');
    return readStorage<SavedSkin[]>(STORAGE_KEYS.skins, [
      {
        fileName: 'NaiiJea.png',
        name: 'NaiiJea',
        path: 'https://mc-heads.net/skin/NaiiJea',
        sizeBytes: 2480,
        modifiedSecs: Math.floor(Date.now() / 1000) - 120,
      },
      {
        fileName: 'Steve.png',
        name: 'Steve',
        path: 'https://mc-heads.net/skin/Steve',
        sizeBytes: 1920,
        modifiedSecs: Math.floor(Date.now() / 1000) - 3600,
      },
      {
        fileName: 'Alex.png',
        name: 'Alex',
        path: 'https://mc-heads.net/skin/Alex',
        sizeBytes: 1840,
        modifiedSecs: Math.floor(Date.now() / 1000) - 7200,
      },
    ]);
  },

  async importSkin(
    sourcePath?: string | null,
    mockData?: { name: string; dataUrl: string }
  ): Promise<SavedSkin | null> {
    if (isTauriRuntime()) {
      return invoke<SavedSkin | null>('import_skin', { sourcePath: sourcePath ?? null });
    }
    if (!mockData) return null;
    const list = await api.listSavedSkins();
    const fileName = mockData.name.toLowerCase().endsWith('.png')
      ? mockData.name
      : `${mockData.name}.png`;
    const added: SavedSkin = {
      fileName,
      name: fileName.replace(/\.png$/i, ''),
      path: mockData.dataUrl,
      sizeBytes: Math.round(mockData.dataUrl.length * 0.75),
      modifiedSecs: Math.floor(Date.now() / 1000),
    };
    const next = [added, ...list.filter((s) => s.fileName !== added.fileName)];
    writeStorage(STORAGE_KEYS.skins, next);
    return added;
  },

  async deleteSkin(fileName: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('delete_skin', { fileName });
    const list = (await api.listSavedSkins()).filter((s) => s.fileName !== fileName);
    writeStorage(STORAGE_KEYS.skins, list);
  },

  async applySkin(skinPath: string, variant: 'classic' | 'slim'): Promise<ApplySkinResult> {
    if (isTauriRuntime()) return invoke<ApplySkinResult>('apply_skin', { skinPath, variant });
    await new Promise((r) => setTimeout(r, 320));
    return { uploaded: false, message: 'LOCAL PREVIEW' };
  },

  // Screenshot Gallery
  async listScreenshots(): Promise<ScreenshotItem[]> {
    if (isTauriRuntime()) return invoke<ScreenshotItem[]>('list_screenshots');
    const now = Math.floor(Date.now() / 1000);
    const makeShot = (bg1: string, bg2: string, glow: string, label: string) =>
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${bg1}"/>
              <stop offset="100%" stop-color="${bg2}"/>
            </linearGradient>
            <radialGradient id="r" cx="52%" cy="42%" r="48%">
              <stop offset="0%" stop-color="${glow}" stop-opacity="0.55"/>
              <stop offset="100%" stop-color="${glow}" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="640" height="360" fill="url(#g)"/>
          <rect width="640" height="360" fill="url(#r)"/>
          <path d="M0 245h80v-28h64v18h72v-42h96v26h84v-34h76v48h88v-20h80v147H0z" fill="#090a0d" opacity="0.72"/>
          <path d="M0 278h110v-18h90v12h120v-24h92v18h108v-14h120v108H0z" fill="#050608" opacity="0.92"/>
          <g fill="${glow}" opacity="0.35">
            <rect x="116" y="210" width="10" height="10"/><rect x="278" y="198" width="12" height="12"/>
            <rect x="442" y="220" width="8" height="8"/><rect x="520" y="206" width="10" height="10"/>
          </g>
          <text x="20" y="34" fill="#e4e4e7" opacity="0.4" font-family="monospace" font-size="13" letter-spacing="2">${label}</text>
        </svg>`
      )}`;
    return [
      {
        path: makeShot('#0b1628', '#05070c', '#38bdf8', 'GLACIER PEAK'),
        fileName: '2026-12-19_22.14.08.png',
        instanceId: 'inst-daily-fabric',
        instanceName: 'Daily Driver',
        timestampSecs: now - 3600,
        sizeBytes: 1_840_000,
      },
      {
        path: makeShot('#0a1f18', '#040806', '#10b981', 'EMERALD VALLEY'),
        fileName: '2026-12-18_19.42.11.png',
        instanceId: 'inst-perf-lab',
        instanceName: 'Performance Lab',
        timestampSecs: now - 86400,
        sizeBytes: 2_210_000,
      },
      {
        path: makeShot('#230c0e', '#080405', '#ef4444', 'BASALT BASTION'),
        fileName: '2026-12-17_14.05.33.png',
        instanceId: 'inst-bedwars-189',
        instanceName: 'Bedwars Classic',
        timestampSecs: now - 172800,
        sizeBytes: 980_000,
      },
      {
        path: makeShot('#1d1407', '#070503', '#f59e0b', 'AMBER CITADEL'),
        fileName: '2026-12-15_23.51.02.png',
        instanceId: 'inst-daily-fabric',
        instanceName: 'Daily Driver',
        timestampSecs: now - 345600,
        sizeBytes: 1_640_000,
      },
    ];
  },

  async copyScreenshotToClipboard(path: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('copy_screenshot_to_clipboard', { path });
    await navigator.clipboard?.writeText(path).catch(() => {});
  },

  async revealScreenshot(path: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('reveal_screenshot', { path });
    emitMockConsole({
      instanceId: 'launcher',
      stream: 'launcher',
      level: 'INFO',
      line: `[Media] Would reveal ${path} in OS file manager.`,
      timestamp: nowTime(),
    });
  },

  // Window Chrome Controls (no-op in browser preview)
  async minimizeWindow(): Promise<void> {
    if (isTauriRuntime()) await getCurrentWindow().minimize();
  },

  async toggleMaximizeWindow(): Promise<void> {
    if (isTauriRuntime()) await getCurrentWindow().toggleMaximize();
  },

  async closeWindow(): Promise<void> {
    if (isTauriRuntime()) await getCurrentWindow().close();
  },

  getJavaOverride(): { mode: 'auto' | 'manual'; manualPath: string } {
    try {
      const raw = localStorage.getItem('loser_launcher_java_override_v1');
      if (!raw) return { mode: 'auto', manualPath: '' };
      return JSON.parse(raw) as { mode: 'auto' | 'manual'; manualPath: string };
    } catch {
      return { mode: 'auto', manualPath: '' };
    }
  },

  setJavaOverride(pref: { mode: 'auto' | 'manual'; manualPath: string }): void {
    try {
      localStorage.setItem('loser_launcher_java_override_v1', JSON.stringify(pref));
    } catch {
      // Ignore quota errors
    }
  },

  async onFileDrop(
    cb: (paths: string[], state: 'over' | 'drop' | 'cancel') => void
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return getCurrentWebview().onDragDropEvent((ev) => {
        if (ev.payload.type === 'enter' || ev.payload.type === 'over') {
          cb([], 'over');
        } else if (ev.payload.type === 'drop') {
          cb(ev.payload.paths, 'drop');
        } else {
          cb([], 'cancel');
        }
      });
    }
    return () => {};
  },
};

export function formatPlaytime(secs?: number): string {
  const s = secs ?? 0;
  if (s < 60) return '0m';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

export function applyThemeAttributes(colorTheme: ColorTheme, uiStyle: UiStyle): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.colorTheme = colorTheme;
    document.documentElement.dataset.uiStyle = uiStyle;
  }
  try {
    localStorage.setItem(
      'loser_launcher_theme_boot_v1',
      JSON.stringify({ colorTheme, uiStyle })
    );
  } catch {
    // Ignore quota errors
  }
}

export function resolveBackgroundSrc(path: string | null): string | null {
  if (!path) return null;
  if (
    path.startsWith('data:') ||
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('asset:') ||
    path === '/backdrop.jpg'
  ) {
    return path;
  }
  if (isTauriRuntime()) {
    return convertFileSrc(path);
  }
  return path;
}
