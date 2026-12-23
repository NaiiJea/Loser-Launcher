export type ModLoaderKind = 'Vanilla' | 'Fabric' | 'Ornithe';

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
  javaMajorOverride?: number | null;
  javaPathOverride?: string | null;
  quickConnectServer?: string | null;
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
  javaMajorOverride?: number | null;
  javaPathOverride?: string | null;
  quickConnectServer?: string | null;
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
  javaPathOverride?: string | null;
  quickConnectServer?: string | null;
}

export interface MinecraftVersionInfo {
  id: string;
  versionType: string;
  url: string;
  releaseTime: string;
}

export interface LoaderVersionInfo {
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

export interface ExportConsoleLogResult {
  savedPath: string;
  usedFallback: boolean;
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
  versions?: string[];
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

export interface InstanceDiskUsage {
  totalBytes: number;
  cacheBytes: number;
  logsBytes: number;
  crashReportsBytes: number;
  cleanedBytes: number;
}

export type DiscordRpcMode = 'off' | 'minimal' | 'detailed';

export interface LauncherSettings {
  defaultRamMinMb: number;
  defaultRamMaxMb: number;
  defaultJvmArgs: string;
  maxConcurrentDownloads: number;
  javaPathOverride: string | null;
  discordRpcEnabled: boolean;
  discordRpcMode: DiscordRpcMode;
}

export interface DiscordRpcStatus {
  mode: DiscordRpcMode;
  enabled: boolean;
  connected: boolean;
  presence: string;
  lastError: string | null;
}

export interface SignatureModSpec {
  slug: string;
  required: boolean;
  versionPin?: string | null;
}

export interface SignaturePack {
  id: string;
  name: string;
  tag: string;
  mcVersion: string;
  loader: string;
  javaMajor?: number | null;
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

export type NavTab =
  | 'home'
  | 'instances'
  | 'packs'
  | 'mods'
  | 'console'
  | 'settings';
