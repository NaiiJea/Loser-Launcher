export type ModLoaderKind = 'Vanilla' | 'Fabric' | 'Forge' | 'NeoForge' | 'Ornithe';

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: ModLoaderKind;
  loaderVersion: string | null;
  ramMinMb: number;
  ramMaxMb: number;
  jvmArgs: string;
  gameDir: string;
  width: number | null;
  height: number | null;
  lastPlayed: string | null;
  createdAt: string;
  modCount: number;
  signaturePackId?: string | null;
  totalPlaytimeSecs?: number;
}

export interface CreateInstanceRequest {
  name: string;
  mcVersion: string;
  loader: ModLoaderKind;
  loaderVersion: string | null;
  ramMinMb: number;
  ramMaxMb: number;
  jvmArgs: string;
  width: number | null;
  height: number | null;
  signaturePackId?: string | null;
}

export interface UpdateInstanceRequest {
  id: string;
  name: string;
  mcVersion: string;
  loader: ModLoaderKind;
  loaderVersion: string | null;
  ramMinMb: number;
  ramMaxMb: number;
  jvmArgs: string;
  width: number | null;
  height: number | null;
}

export interface MinecraftVersionInfo {
  id: string;
  versionType: string;
  url: string;
  releaseTime: string;
}

export interface FabricLoaderVersion {
  version: string;
  stable: boolean;
}

export interface DownloadProgressEvent {
  instanceId: string;
  stage: string;
  current: number;
  total: number;
  currentFile: string;
  bytesDownloaded: number;
  done: boolean;
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';

export interface ConsoleLogEvent {
  instanceId: string;
  stream: 'stdout' | 'stderr' | 'launcher';
  level: LogLevel;
  line: string;
  timestamp: string;
}

export type LaunchStateKind = 'Idle' | 'Downloading' | 'Running' | 'Crashed';

export interface LaunchState {
  state: LaunchStateKind;
  instanceId: string | null;
  message: string | null;
  exitCode: number | null;
}

export interface JavaInstallation {
  path: string;
  majorVersion: number;
  versionString: string;
  vendor: string;
  isManaged: boolean;
}

export type AccountType = 'Offline' | 'Microsoft';

export interface Account {
  id: string;
  username: string;
  uuid: string;
  accountType: AccountType;
  isActive: boolean;
}

export interface DeviceCodePrompt {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  message: string;
}

export interface MsAuthErrorEvent {
  message: string;
}

export interface ModrinthModHit {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  iconUrl: string | null;
  categories: string[];
  latestVersion: string | null;
}

export interface ModrinthSearchResponse {
  hits: ModrinthModHit[];
  totalHits: number;
  offset: number;
  limit: number;
}

export interface InstalledMod {
  fileName: string;
  enabled: boolean;
  sizeBytes: number;
  displayName: string;
}

export type ContentPackKind = 'resourcepacks' | 'shaderpacks';

export interface ContentPackItem {
  fileName: string;
  isDir: boolean;
  sizeBytes: number;
}

export type ColorTheme = 'ice' | 'emerald' | 'crimson' | 'amber' | 'mono';
export type BackgroundPreset =
  | 'void'
  | 'deep-freeze'
  | 'nether'
  | 'end'
  | 'voxel-grid'
  | 'custom';
export type UiStyle = 'modern' | 'pixel';
export type EditionMode = 'java' | 'bedrock';

export interface LauncherSettings {
  defaultRamMinMb: number;
  defaultRamMaxMb: number;
  defaultJvmArgs: string;
  serverStatusIp: string;
  maxConcurrentDownloads: number;
  colorTheme: ColorTheme;
  backgroundPreset: BackgroundPreset;
  customBackgroundPath: string | null;
  backgroundBlur: number;
  backgroundDim: number;
  uiStyle: UiStyle;
  discordRpcEnabled: boolean;
  discordAppId: string | null;
  customJavaPath: string | null;
}

export interface ServerStatus {
  ip: string;
  online: boolean;
  hostname: string | null;
  motd: string | null;
  playersOnline: number;
  playersMax: number;
  version: string | null;
  icon: string | null;
}

export interface SignatureModSpec {
  slug: string;
  required: boolean;
}

export interface SignaturePack {
  id: string;
  name: string;
  tag: string;
  mcVersion: string;
  loader: string;
  recommendedRamMb: number;
  mods: SignatureModSpec[];
}

export interface SignatureProgressEvent {
  packId: string;
  step: string;
  current: number;
  total: number;
  percent: number;
  done: boolean;
}

export interface InstallSignaturePackResult {
  instance: Instance;
  installedMods: InstalledMod[];
  skippedOptional: string[];
}

export interface BedrockStatus {
  available: boolean;
  comMojangPath: string | null;
}

export interface SavedSkin {
  fileName: string;
  name: string;
  path: string;
  sizeBytes: number;
  modifiedSecs: number;
}

export interface ApplySkinResult {
  uploaded: boolean;
  message: string;
}

export interface ScreenshotItem {
  path: string;
  fileName: string;
  instanceId: string;
  instanceName: string;
  timestampSecs: number;
  sizeBytes: number;
}

export type NavTab =
  | 'home'
  | 'instances'
  | 'packs'
  | 'mods'
  | 'skins'
  | 'media'
  | 'console'
  | 'settings';
