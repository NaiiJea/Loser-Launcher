import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Shirt,
  Package,
  Boxes,
  Server,
} from 'lucide-react';
import { api, formatPlaytime } from '../lib/tauri';
import { SkinCanvas3D } from '../components/SkinCanvas3D';
import { PackIcon } from '../components/PackIcon';
import { getVersionThumbnail } from '../lib/versionThumbnails';
import type {
  Account,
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
  activeAccount: Account | null;
  onSelectInstance: (id: string) => void;
  onNewInstance: () => void;
  onLaunch: (id: string, quickJoinServer?: string | null) => void;
  onKill: () => void;
  onOpenFolder: (id: string) => void;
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

const PRESET_SERVERS = ['play.hoplite.gg', 'play.mccisland.net', 'minemen.club'];

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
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
  activeAccount,
  onSelectInstance,
  onNewInstance,
  onLaunch,
  onKill,
  onOpenFolder,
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

  const quickPlayServers = useMemo(() => {
    const cleanPrimary = serverIp.trim();
    const list: Array<{ host: string; isPrimary: boolean }> = [];
    const seen = new Set<string>();
    if (cleanPrimary) {
      seen.add(cleanPrimary.toLowerCase());
      list.push({ host: cleanPrimary, isPrimary: true });
    }
    for (const host of PRESET_SERVERS) {
      if (list.length >= 4) break;
      if (!seen.has(host.toLowerCase())) {
        seen.add(host.toLowerCase());
        list.push({ host, isPrimary: false });
      }
    }
    return list;
  }, [serverIp]);

  const commitIp = () => {
    setEditingIp(false);
    const next = draftIp.trim();
    if (next && next !== serverIp) onChangeServerIp(next);
    else if (next) loadServer(next);
  };

  const handleQuickJoinHost = (host: string) => {
    const clean = host.trim();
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
    const port =
      Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? parsedPort
        : 19132;
    setSwitcherOpen(false);
    onLaunchBedrockServer(cleanIp, cleanIp, port);
  };

  const canQuickJoin =
    Boolean(serverIp.trim()) &&
    (effectiveEdition === 'bedrock' || (Boolean(selectedInstance) && !isBusy));

  return (
    <div className="flex h-full w-full gap-4 py-4 pr-4 lg:py-5 lg:pr-5 overflow-hidden select-none">
      {/* Main Left Column: Framed 3D Studio Stage + Bottom Quick Play Bar */}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* Framed NoRisk 3D Character Studio Stage */}
        <section className="norisk-stage flex min-h-0 flex-1 flex-col justify-between rounded-2xl p-4">
          {/* 3D Perspective Grid & Volumetric Misty Spotlight */}
          <div className="norisk-grid-ceiling-wrap" aria-hidden="true">
            <div className="norisk-grid-ceiling" />
          </div>
          <div className="norisk-grid-floor-wrap" aria-hidden="true">
            <div className="norisk-grid-floor" />
          </div>
          <div className="norisk-spotlight" aria-hidden="true" />

          {/* Top Bar Inside Stage */}
          <div className="relative z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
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
                        className={`rounded-md px-2.5 py-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                          active ? 'accent-btn' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              )}

              <span className="glass-pill inline-flex h-7 items-center rounded-lg px-2.5 font-mono-code text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 max-w-[180px] truncate">
                {effectiveEdition === 'bedrock'
                  ? 'BEDROCK'
                  : selectedInstance?.name ?? 'NO PROFILE'}
              </span>
            </div>

            {/* Right: Server Status Pill + Quick-Join + Skins Shortcut */}
            <div className="flex items-center gap-2">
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
                  className="glass-input h-7 w-[195px] rounded-full px-3 font-mono-code text-[11px]"
                  placeholder="server ip"
                  autoFocus
                />
              ) : (
                <div className="glass-pill inline-flex h-7 items-center gap-2 rounded-full pl-3 pr-1.5 text-[10.5px] font-mono-code text-zinc-200">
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
                    className="hover:text-white transition-colors cursor-pointer max-w-[140px] truncate"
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
                    onClick={() => handleQuickJoinHost(serverIp)}
                    className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full accent-btn disabled:opacity-35 transition-colors cursor-pointer"
                    title="Quick Join"
                    aria-label="Quick join server"
                  >
                    <Play className="h-2.5 w-2.5 fill-current ml-0.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => onNavigate('skins')}
                className="glass-pill flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300 hover:text-[var(--ll-accent)] transition-colors cursor-pointer"
                title="Skins"
                aria-label="Open skins"
              >
                <Shirt className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Centerpiece: Floating Username + Live 3D Skin Stage */}
          <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center pt-2 pb-1">
            <div className="mb-1 font-display text-[15px] font-bold uppercase tracking-[0.22em] text-white/95 drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
              {activeAccount?.username || 'PLAYER'}
            </div>
            <div className="min-h-0 w-full max-w-[340px] flex-1">
              <SkinCanvas3D username={activeAccount?.username ?? 'Steve'} />
            </div>
          </div>

          {/* Bottom-Center Unified Launch Dock */}
          <div className="relative z-20 flex flex-col items-center gap-2 pb-0.5">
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

            <div className="relative w-[392px] max-w-full" ref={switcherRef}>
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
                          const pt =
                            (inst.totalPlaytimeSecs ?? 0) >= 60
                              ? ` • ${formatPlaytime(inst.totalPlaytimeSecs)}`
                              : '';
                          const thumb = getVersionThumbnail(inst.mcVersion);
                          return (
                            <button
                              key={inst.id}
                              type="button"
                              onClick={() => {
                                onSelectInstance(inst.id);
                                setSwitcherOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white/[0.09] text-white'
                                  : 'text-zinc-300 hover:bg-white/[0.05]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="relative h-[28px] w-[42px] shrink-0 overflow-hidden rounded border border-white/[0.12] bg-black">
                                  <img
                                    src={thumb.src}
                                    alt={inst.mcVersion}
                                    className="h-full w-full object-cover"
                                  />
                                  {inst.signaturePackId && (
                                    <div className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-sm bg-black/80">
                                      <PackIcon packId={inst.signaturePackId} size={13} />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-[12.5px] font-semibold leading-tight">
                                    {inst.name}
                                  </div>
                                  <div className="mt-0.5 font-mono-code text-[9.5px] uppercase tracking-wider text-zinc-400">
                                    {inst.mcVersion} • {inst.loader}
                                    {pt}
                                  </div>
                                </div>
                              </div>
                              {active && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ll-accent)]" />
                              )}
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

              <div className="glass-dock flex h-[60px] w-full items-stretch overflow-hidden rounded-xl">
                {effectiveEdition === 'bedrock' ? (
                  <button
                    id="play-bedrock-btn"
                    type="button"
                    onClick={onLaunchBedrock}
                    className="launch-btn-hero flex flex-1 flex-col items-center justify-center cursor-pointer"
                  >
                    <span className="font-display text-[15px] font-extrabold uppercase tracking-[0.2em] leading-none">
                      LAUNCH
                    </span>
                    <span className="mt-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.12em] opacity-80">
                      BEDROCK EDITION
                    </span>
                  </button>
                ) : selectedInstance ? (
                  isDownloading ? (
                    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#09090D]/90 px-4">
                      <div
                        className="absolute inset-y-0 left-0 ll-progress-fill"
                        style={{ width: `${Math.max(4, progressPct)}%` }}
                      />
                      <span className="relative z-10 font-mono-code text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ll-accent)] truncate max-w-full">
                        {stageLabel}
                      </span>
                      <span className="relative z-10 mt-0.5 font-mono-code text-[9.5px] uppercase tracking-[0.08em] text-zinc-400">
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
                      <span className="inline-flex items-center gap-2 font-display text-[15px] font-bold uppercase tracking-[0.18em] leading-none">
                        <Square className="h-3.5 w-3.5 fill-current" />
                        STOP
                      </span>
                      <span className="mt-1 font-mono-code text-[9.5px] uppercase tracking-[0.1em] text-white/80">
                        {profileSub}
                      </span>
                    </button>
                  ) : (
                    <button
                      id="play-instance-btn"
                      type="button"
                      disabled={isBusy}
                      onClick={() => onLaunch(selectedInstance.id)}
                      className="launch-btn-hero flex flex-1 flex-col items-center justify-center disabled:opacity-50 cursor-pointer"
                    >
                      <span className="font-display text-[15px] font-extrabold uppercase tracking-[0.2em] leading-none">
                        LAUNCH
                      </span>
                      <span className="mt-1 font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.12em] opacity-80">
                        {profileSub}
                      </span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={onNewInstance}
                    className="launch-btn-hero flex flex-1 flex-col items-center justify-center cursor-pointer"
                  >
                    <span className="font-display text-[14px] font-extrabold uppercase tracking-[0.18em] leading-none">
                      NEW PROFILE
                    </span>
                  </button>
                )}

                <button
                  id="launch-profile-switcher-btn"
                  type="button"
                  onClick={() => setSwitcherOpen((v) => !v)}
                  className="flex w-12 shrink-0 items-center justify-center border-l border-white/[0.12] bg-[#0B0B10]/88 text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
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
        </section>

        {/* Bottom LabyMod-Style Quick Play Server Strip */}
        <div className="glass-panel flex h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 overflow-x-auto">
          <span className="shrink-0 font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            QUICK PLAY
          </span>
          <span className="h-4 w-px shrink-0 bg-white/[0.09]" aria-hidden="true" />
          <div className="flex items-center gap-1.5 min-w-0">
            {quickPlayServers.map((srv) => {
              const disabled = effectiveEdition === 'java' && (!selectedInstance || isBusy);
              return (
                <button
                  key={srv.host}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleQuickJoinHost(srv.host)}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 font-mono-code text-[10px] font-medium text-zinc-300 hover:border-[var(--ll-accent)]/45 hover:bg-white/[0.07] hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
                  title={`Quick join ${srv.host}`}
                >
                  {srv.isPrimary ? (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        serverStatus?.online ? 'bg-[#10B981]' : 'bg-zinc-500'
                      }`}
                    />
                  ) : (
                    <Server className="h-2.5 w-2.5 text-zinc-500" />
                  )}
                  <span>{srv.host}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Utility Panel: Profiles + Active Specs */}
      <aside className="glass-panel hidden md:flex w-[276px] xl:w-[296px] shrink-0 flex-col rounded-2xl overflow-hidden">
        {/* Profiles List */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3 shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-[11.5px] font-bold uppercase tracking-[0.16em] text-zinc-100">
                PROFILES
              </span>
              <span className="rounded bg-white/[0.07] px-1.5 py-[1px] font-mono-code text-[9.5px] text-zinc-400">
                {instances.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onNewInstance}
              className="flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:border-[var(--ll-accent)]/50 hover:text-[var(--ll-accent)] transition-colors cursor-pointer"
              title="New Profile"
              aria-label="New profile"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {instances.length === 0 ? (
              <div className="flex h-full items-center justify-center font-mono-code text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                NO PROFILES
              </div>
            ) : (
              instances.map((inst) => {
                const active = selectedInstance?.id === inst.id;
                const pt = formatPlaytime(inst.totalPlaytimeSecs);
                const thumb = getVersionThumbnail(inst.mcVersion);
                return (
                  <div
                    key={inst.id}
                    onClick={() => onSelectInstance(inst.id)}
                    className={`group relative flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer transition-colors ${
                      active
                        ? 'll-card-active'
                        : 'll-card hover:border-white/[0.16]'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full bg-[var(--ll-accent)]" />
                    )}
                    <div className="relative h-[36px] w-[44px] shrink-0 overflow-hidden rounded-lg border border-white/[0.12] bg-black ml-0.5">
                      <img
                        src={thumb.src}
                        alt={inst.mcVersion}
                        className="h-full w-full object-cover"
                      />
                      {inst.signaturePackId && (
                        <div className="absolute bottom-0.5 right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-sm border border-white/[0.16] bg-black/85">
                          <PackIcon packId={inst.signaturePackId} size={14} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-[12px] font-semibold text-zinc-100 leading-tight">
                        {inst.name}
                      </div>
                      <div className="mt-1 flex items-center gap-1 font-mono-code text-[9px] uppercase tracking-wider text-zinc-400">
                        <span>{inst.mcVersion}</span>
                        <span className="text-zinc-600">•</span>
                        <span className={inst.loader !== 'Vanilla' ? 'text-[var(--ll-accent)]' : ''}>
                          {inst.loader}
                        </span>
                        <span className="text-zinc-600">•</span>
                        <span>{pt}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onLaunch(inst.id);
                      }}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all cursor-pointer disabled:opacity-35 ${
                        active
                          ? 'accent-btn'
                          : 'border border-white/[0.08] bg-white/[0.04] text-zinc-400 opacity-75 group-hover:opacity-100 hover:border-[var(--ll-accent)]/50 hover:text-[var(--ll-accent)]'
                      }`}
                      title={`Launch ${inst.name}`}
                      aria-label={`Launch ${inst.name}`}
                    >
                      <Play className="h-3 w-3 fill-current ml-0.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Active Profile Specs & Shortcuts */}
        {selectedInstance && (
          <div className="shrink-0 border-t border-white/[0.08] bg-black/28 p-3.5 space-y-2.5">
            <div className="font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              SPECS
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  RAM
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-zinc-100">
                  {formatGb(selectedInstance.ramMaxMb)}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  MODS
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-zinc-100">
                  {selectedInstance.modCount}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  TIME
                </div>
                <div className="mt-0.5 font-mono-code text-[12px] font-semibold text-[var(--ll-accent)]">
                  {formatPlaytime(selectedInstance.totalPlaytimeSecs)}
                </div>
              </div>
              <div className="ll-card rounded-lg px-2.5 py-2">
                <div className="font-mono-code text-[8.5px] uppercase tracking-[0.14em] text-zinc-500">
                  LOADER
                </div>
                <div className="mt-0.5 truncate font-mono-code text-[11px] font-semibold uppercase text-zinc-100">
                  {selectedInstance.loader}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('mods')}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <Package className="h-3 w-3 text-zinc-400" />
                MODS
              </button>
              <button
                type="button"
                onClick={() => onNavigate('packs')}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <Boxes className="h-3 w-3 text-zinc-400" />
                PACKS
              </button>
              <button
                type="button"
                onClick={() => onOpenFolder(selectedInstance.id)}
                className="flex h-8 items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] font-mono-code text-[9.5px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <FolderOpen className="h-3 w-3 text-zinc-400" />
                FOLDER
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
