import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Check,
  Plus,
  RefreshCw,
  AlertTriangle,
  Terminal,
  Square,
  Play,
  FolderOpen,
} from 'lucide-react';
import { api, formatPlaytime } from '../lib/tauri';
import type {
  BedrockStatus,
  DownloadProgressEvent,
  EditionMode,
  Instance,
  LaunchState,
  NavTab,
  ServerStatus,
} from '../types/launcher';

interface HomeViewProps {
  instances: Instance[];
  selectedInstance: Instance | null;
  onSelectInstance: (id: string) => void;
  onNewInstance: () => void;
  onLaunch: (id: string, quickJoinServer?: string | null) => void;
  onKill: () => void;
  launchState: LaunchState;
  downloadProgress: DownloadProgressEvent | null;
  serverIp: string;
  onChangeServerIp: (ip: string) => void;
  onNavigate: (tab: NavTab) => void;
  bedrockStatus: BedrockStatus;
  edition: EditionMode;
  onChangeEdition: (edition: EditionMode) => void;
  onLaunchBedrock: () => void;
  onLaunchBedrockServer: (name: string, ip: string, port: number) => void;
  onOpenBedrockFolder: () => void;
}

function splitHostPort(raw: string, fallbackPort: number): { ip: string; port: number } {
  const clean = raw.trim();
  const idx = clean.lastIndexOf(':');
  if (idx > 0 && idx < clean.length - 1) {
    const parsed = Number(clean.slice(idx + 1));
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      return { ip: clean.slice(0, idx), port: parsed };
    }
  }
  return { ip: clean, port: fallbackPort };
}

export function HomeView({
  instances,
  selectedInstance,
  onSelectInstance,
  onNewInstance,
  onLaunch,
  onKill,
  launchState,
  downloadProgress,
  serverIp,
  onChangeServerIp,
  onNavigate,
  bedrockStatus,
  edition,
  onChangeEdition,
  onLaunchBedrock,
  onLaunchBedrockServer,
  onOpenBedrockFolder,
}: HomeViewProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [editingIp, setEditingIp] = useState(false);
  const [draftIp, setDraftIp] = useState(serverIp);

  const [bedrockIp, setBedrockIp] = useState('play.lbsg.net');
  const [bedrockPort, setBedrockPort] = useState('19132');

  const loadServer = useCallback(async (ip: string) => {
    const clean = ip.trim();
    if (!clean) {
      setServerStatus(null);
      return;
    }
    setServerLoading(true);
    try {
      setServerStatus(await api.fetchServerStatus(clean));
    } catch {
      setServerStatus(null);
    } finally {
      setServerLoading(false);
    }
  }, []);

  useEffect(() => {
    setDraftIp(serverIp);
    loadServer(serverIp);
  }, [serverIp, loadServer]);

  useEffect(() => {
    if (!switcherOpen) return;
    const onClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [switcherOpen]);

  const effectiveEdition: EditionMode = bedrockStatus.available ? edition : 'java';

  const isDownloading =
    launchState.state === 'Downloading' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isRunning =
    launchState.state === 'Running' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isCrashed =
    launchState.state === 'Crashed' &&
    selectedInstance &&
    launchState.instanceId === selectedInstance.id;
  const isBusy = launchState.state === 'Downloading' || launchState.state === 'Running';

  const progressPct =
    downloadProgress && downloadProgress.total > 0
      ? Math.min(100, Math.round((downloadProgress.current / downloadProgress.total) * 100))
      : 0;

  const playtimeSuffix =
    selectedInstance && (selectedInstance.totalPlaytimeSecs ?? 0) >= 60
      ? ` • ${formatPlaytime(selectedInstance.totalPlaytimeSecs)}`
      : '';

  const profileSub = selectedInstance
    ? `${selectedInstance.mcVersion} • ${selectedInstance.loader.toUpperCase()}${playtimeSuffix}`
    : 'NO PROFILE';

  const stageLabel = downloadProgress
    ? `${downloadProgress.stage.toUpperCase()} ${progressPct}%`
    : 'STARTING JVM...';

  const commitIp = () => {
    setEditingIp(false);
    const next = draftIp.trim();
    if (next && next !== serverIp) onChangeServerIp(next);
    else if (next) loadServer(next);
  };

  const handleQuickJoin = () => {
    const clean = serverIp.trim();
    if (!clean) return;
    if (effectiveEdition === 'bedrock') {
      const { ip, port } = splitHostPort(clean, 19132);
      onLaunchBedrockServer(ip, ip, port);
      return;
    }
    if (!selectedInstance || isBusy) return;
    onLaunch(selectedInstance.id, clean);
  };

  const handleBedrockServerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanIp = bedrockIp.trim();
    if (!cleanIp) return;
    const parsedPort = Number(bedrockPort);
    const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 19132;
    setSwitcherOpen(false);
    onLaunchBedrockServer(cleanIp, cleanIp, port);
  };

  const canQuickJoin =
    Boolean(serverIp.trim()) &&
    (effectiveEdition === 'bedrock' || (Boolean(selectedInstance) && !isBusy));

  return (
    <div className="relative flex h-full w-full flex-col justify-between px-8 pb-9 pt-2 select-none">
      {/* Top-left minimal wordmark + compact live server pill */}
      <div className="flex flex-col items-start gap-2.5">
        <div
          data-tauri-drag-region
          className="font-display text-[20px] font-bold uppercase tracking-[0.22em] text-white/95 drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]"
        >
          LOSER LAUNCHER
        </div>

        {/* Compact Server Status Pill with Quick-Join */}
        {editingIp ? (
          <input
            type="text"
            value={draftIp}
            onChange={(e) => setDraftIp(e.target.value)}
            onBlur={commitIp}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitIp();
              if (e.key === 'Escape') setEditingIp(false);
            }}
            className="glass-input h-7 w-[220px] rounded-full px-3 font-mono-code text-[11px]"
            placeholder="server ip"
            autoFocus
          />
        ) : (
          <div className="glass-pill inline-flex h-7 items-center gap-2 rounded-full pl-3 pr-1.5 text-[11px] font-mono-code text-zinc-200">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                serverLoading
                  ? 'bg-[#F59E0B]'
                  : serverStatus?.online
                    ? 'bg-[#10B981]'
                    : 'bg-zinc-500'
              }`}
            />
            <button
              type="button"
              onClick={() => setEditingIp(true)}
              className="hover:text-white transition-colors cursor-pointer"
              title="Edit server IP"
            >
              {serverIp || 'SERVER'}
            </button>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-300">
              {serverStatus?.online ? serverStatus.playersOnline.toLocaleString() : 'OFF'}
            </span>
            <button
              type="button"
              onClick={() => loadServer(serverIp)}
              className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              aria-label="Refresh server status"
            >
              <RefreshCw className={`h-3 w-3 ${serverLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              id="quick-join-btn"
              type="button"
              disabled={!canQuickJoin}
              onClick={handleQuickJoin}
              className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full accent-btn disabled:opacity-35 transition-colors cursor-pointer"
              title="Quick Join"
              aria-label="Quick join server"
            >
              <Play className="h-2.5 w-2.5 fill-current ml-0.5" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom-center Lunar / NoRisk Launch Dock */}
      <div className="flex flex-col items-center gap-2.5">
        {isCrashed && effectiveEdition === 'java' && (
          <button
            type="button"
            onClick={() => onNavigate('console')}
            className="glass-pill inline-flex items-center gap-2 rounded-full border-[#EF4444]/40 px-3.5 py-1 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#FCA5A5] hover:bg-[#EF4444]/15 transition-colors cursor-pointer"
          >
            <AlertTriangle className="h-3 w-3 text-[#EF4444]" />
            CRASHED • VIEW LOG
            <Terminal className="h-3 w-3" />
          </button>
        )}

        {/* Edition Switch (shown only when Bedrock is available) */}
        {bedrockStatus.available && (
          <div className="glass-pill inline-flex items-center gap-0.5 rounded-lg p-0.5">
            {(['java', 'bedrock'] as EditionMode[]).map((mode) => {
              const active = effectiveEdition === mode;
              return (
                <button
                  key={mode}
                  id={`edition-switch-${mode}`}
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onChangeEdition(mode);
                  }}
                  className={`rounded-md px-3 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                    active ? 'accent-btn' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        )}

        <div className="relative" ref={switcherRef}>
          {/* Upward Quick Profile Switcher / Bedrock Actions */}
          {switcherOpen && (
            <div className="glass-popover absolute bottom-full left-0 right-0 z-40 mb-2.5 rounded-xl p-2">
              {effectiveEdition === 'bedrock' ? (
                <div className="space-y-2">
                  <button
                    id="bedrock-open-folder-btn"
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onOpenBedrockFolder();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-200 hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--ll-accent)]" />
                    OPEN COM.MOJANG
                  </button>
                  <div className="border-t border-white/[0.08] pt-2">
                    <div className="px-1 pb-1.5 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                      JOIN SERVER
                    </div>
                    <form onSubmit={handleBedrockServerSubmit} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={bedrockIp}
                        onChange={(e) => setBedrockIp(e.target.value)}
                        placeholder="IP"
                        className="glass-input h-8 min-w-0 flex-1 rounded-lg px-2.5 font-mono-code text-[11px]"
                      />
                      <input
                        type="text"
                        value={bedrockPort}
                        onChange={(e) => setBedrockPort(e.target.value)}
                        placeholder="19132"
                        className="glass-input h-8 w-[68px] rounded-lg px-2 font-mono-code text-[11px]"
                      />
                      <button
                        type="submit"
                        className="accent-btn h-8 rounded-lg px-2.5 font-mono-code text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                      >
                        JOIN
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <>
                  <div className="max-h-[210px] overflow-y-auto space-y-0.5">
                    {instances.map((inst) => {
                      const active = selectedInstance?.id === inst.id;
                      const pt = (inst.totalPlaytimeSecs ?? 0) >= 60 ? ` • ${formatPlaytime(inst.totalPlaytimeSecs)}` : '';
                      return (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => {
                            onSelectInstance(inst.id);
                            setSwitcherOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/[0.09] text-white'
                              : 'text-zinc-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-semibold leading-tight">
                              {inst.name}
                            </div>
                            <div className="mt-0.5 font-mono-code text-[10px] uppercase tracking-wider text-zinc-400">
                              {inst.mcVersion} • {inst.loader}{pt}
                            </div>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ll-accent)]" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1 border-t border-white/[0.08] pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSwitcherOpen(false);
                        onNewInstance();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 font-mono-code text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--ll-accent)] hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      NEW PROFILE
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Unified Launch Dock */}
          <div className="glass-dock flex h-[66px] w-[372px] max-w-[85vw] items-stretch overflow-hidden rounded-xl">
            {effectiveEdition === 'bedrock' ? (
              <button
                id="play-bedrock-btn"
                type="button"
                onClick={onLaunchBedrock}
                className="flex flex-1 flex-col items-center justify-center accent-btn transition-colors cursor-pointer"
              >
                <span className="font-display text-[16px] font-extrabold uppercase tracking-[0.18em] leading-none">
                  LAUNCH
                </span>
                <span className="mt-1 font-mono-code text-[10px] font-semibold uppercase tracking-[0.1em] opacity-75">
                  BEDROCK EDITION
                </span>
              </button>
            ) : selectedInstance ? (
              isDownloading ? (
                <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#0C0C0F]/90 px-4">
                  {/* Inline horizontal fill progress bar */}
                  <div
                    className="absolute inset-y-0 left-0 ll-progress-fill"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                  <span className="relative z-10 font-mono-code text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ll-accent)] truncate max-w-full">
                    {stageLabel}
                  </span>
                  <span className="relative z-10 mt-0.5 font-mono-code text-[10px] uppercase tracking-[0.08em] text-zinc-400">
                    {profileSub}
                  </span>
                </div>
              ) : isRunning ? (
                <button
                  id="kill-instance-btn"
                  type="button"
                  onClick={onKill}
                  className="flex flex-1 flex-col items-center justify-center bg-[#EF4444] text-white hover:bg-red-600 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 font-display text-[15px] font-bold uppercase tracking-[0.16em] leading-none">
                    <Square className="h-3.5 w-3.5 fill-current" />
                    STOP
                  </span>
                  <span className="mt-1 font-mono-code text-[10px] uppercase tracking-[0.1em] text-white/75">
                    {profileSub}
                  </span>
                </button>
              ) : (
                <button
                  id="play-instance-btn"
                  type="button"
                  disabled={isBusy}
                  onClick={() => onLaunch(selectedInstance.id)}
                  className="flex flex-1 flex-col items-center justify-center accent-btn disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <span className="font-display text-[16px] font-extrabold uppercase tracking-[0.18em] leading-none">
                    LAUNCH
                  </span>
                  <span className="mt-1 font-mono-code text-[10px] font-semibold uppercase tracking-[0.1em] opacity-75">
                    {profileSub}
                  </span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onNewInstance}
                className="flex flex-1 flex-col items-center justify-center accent-btn transition-colors cursor-pointer"
              >
                <span className="font-display text-[14px] font-extrabold uppercase tracking-[0.16em] leading-none">
                  NEW PROFILE
                </span>
              </button>
            )}

            {/* Attached Quick Selector Chevron */}
            <button
              id="launch-profile-switcher-btn"
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              className="flex w-12 shrink-0 items-center justify-center border-l border-white/[0.12] bg-[#0C0C0F]/85 text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              aria-label={effectiveEdition === 'bedrock' ? 'Bedrock actions' : 'Switch profile'}
              aria-expanded={switcherOpen}
            >
              <ChevronUp
                className={`h-4 w-4 transition-transform duration-150 ${
                  switcherOpen ? 'rotate-180 text-[var(--ll-accent)]' : ''
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
