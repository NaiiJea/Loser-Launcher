export interface ReleaseInfo {
  tag: string;
  name: string;
  assetUrl: string;
  assetName: string;
  assetSize: number;
  sha256Url?: string;
}

export interface ExistingInstallInfo {
  installed: boolean;
  installDir: string;
  exePath?: string;
  version?: string;
}

export interface InstallResult {
  installDir: string;
  exePath: string;
  version: string;
}

export interface ProgressEvent {
  stage: 'downloading' | 'verifying' | 'installing' | 'complete' | string;
  percent: number;
  message: string;
}

export interface InstallerErrorPayload {
  code?: string;
  message?: string;
}
