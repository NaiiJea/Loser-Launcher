import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Play,
  Layers,
  Boxes,
  Package,
  Terminal,
  Settings,
  Plus,
  LogIn,
  Square,
  Download,
  CornerDownLeft,
  FolderOpen,
  Palette,
  Sparkles,
} from 'lucide-react';
import { LAUNCHER_LOOKS, type LauncherLookId } from '../lib/looks';
import type { Instance, LaunchState, NavTab, SignaturePack } from '../types/launcher';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeTab: NavTab;
  instances: Instance[];
  selectedInstanceId: string | null;
  packs: SignaturePack[];
  launchState: LaunchState;
  onSelectTab: (tab: NavTab) => void;
  onSelectInstance: (id: string) => void;
  onLaunchInstance: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onKillInstance: () => void;
  onNewInstance: () => void;
  onOpenMsLogin: () => void;
  onInstallPack: (pack: SignaturePack) => void;
  launcherLook: LauncherLookId;
  onSelectLauncherLook: (id: LauncherLookId) => void;
  tqqEnabled: boolean;
  onToggleTqqMode: () => void;
}

interface PaletteItem {
  id: string;
  group: 'ACTIONS' | 'LOOK' | 'NAV' | 'PROFILES' | 'PACKS';
  label: string;
  meta: string;
  keywords?: string;
  icon: typeof Play;
  run: () => void;
}

const SHOW_SIGNATURE_PACKS_IN_PALETTE = true;

const NAV_ENTRIES: Array<{ id: NavTab; label: string; icon: typeof Play }> = [
  { id: 'home', label: 'PLAY', icon: Play },
  { id: 'instances', label: 'PROFILES', icon: Layers },
  { id: 'mods', label: 'MODS', icon: Package },
  { id: 'console', label: 'CONSOLE', icon: Terminal },
  { id: 'settings', label: 'SETTINGS', icon: Settings },
];

export function CommandPalette({
  open,
  onClose,
  activeTab,
  instances,
  selectedInstanceId,
  packs,
  launchState,
  onSelectTab,
  onSelectInstance,
  onLaunchInstance,
  onOpenFolder,
  onKillInstance,
  onNewInstance,
  onOpenMsLogin,
  onInstallPack,
  launcherLook,
  onSelectLauncherLook,
  tqqEnabled,
  onToggleTqqMode,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    const selectedInstance =
      instances.find((i) => i.id === selectedInstanceId) ?? instances[0] ?? null;

    const lastPlayedInstance = (() => {
      if (instances.length === 0) return null;
      let latest: Instance | null = null;
      let latestTs = -Infinity;
      for (const inst of instances) {
        if (!inst.lastPlayed) continue;
        const ts = Date.parse(inst.lastPlayed);
        if (!Number.isNaN(ts) && ts > latestTs) {
          latestTs = ts;
          latest = inst;
        }
      }
      return latest ?? selectedInstance;
    })();

    if (launchState.state === 'Running') {
      list.push({
        id: 'action-stop',
        group: 'ACTIONS',
        label: 'STOP',
        meta: 'RUNNING',
        icon: Square,
        run: () => {
          onKillInstance();
          onClose();
        },
      });
    } else if (lastPlayedInstance && launchState.state !== 'Downloading') {
      list.push({
        id: 'action-launch-last',
        group: 'ACTIONS',
        label: 'LAUNCH LAST INSTANCE',
        meta: lastPlayedInstance.name,
        icon: Play,
        run: () => {
          onSelectInstance(lastPlayedInstance.id);
          onLaunchInstance(lastPlayedInstance.id);
          onClose();
        },
      });
    }

    if (selectedInstance) {
      list.push({
        id: 'action-open-folder',
        group: 'ACTIONS',
        label: 'OPEN INSTANCE FOLDER',
        meta: selectedInstance.name,
        icon: FolderOpen,
        run: () => {
          onClose();
          onOpenFolder(selectedInstance.id);
        },
      });
    }

    list.push(
      {
        id: 'action-open-console',
        group: 'ACTIONS',
        label: 'OPEN CONSOLE',
        meta: activeTab === 'console' ? 'ACTIVE' : 'LOGS',
        icon: Terminal,
        run: () => {
          onSelectTab('console');
          onClose();
        },
      },
      {
        id: 'action-new',
        group: 'ACTIONS',
        label: 'NEW PROFILE',
        meta: 'CREATE',
        icon: Plus,
        run: () => {
          onClose();
          onNewInstance();
        },
      },
      {
        id: 'action-ms-login',
        group: 'ACTIONS',
        label: 'MICROSOFT LOGIN',
        meta: 'ACCOUNT',
        icon: LogIn,
        run: () => {
          onClose();
          onOpenMsLogin();
        },
      }
    );

    for (const look of LAUNCHER_LOOKS) {
      const isCurrent = launcherLook === look.id;
      list.push({
        id: `look-${look.id}`,
        group: 'LOOK',
        label: look.name.toUpperCase(),
        meta: isCurrent ? 'ACTIVE · LOOK' : 'LOOK',
        keywords: `look theme appearance ${look.id} ${look.name} ${look.description}`,
        icon: Palette,
        run: () => {
          if (!isCurrent) {
            onSelectLauncherLook(look.id);
          }
          onClose();
        },
      });
    }

    for (const nav of NAV_ENTRIES) {
      list.push({
        id: `nav-${nav.id}`,
        group: 'NAV',
        label: nav.label,
        meta: activeTab === nav.id ? 'ACTIVE' : 'TAB',
        icon: nav.icon,
        run: () => {
          onSelectTab(nav.id);
          onClose();
        },
      });
    }

    for (const inst of instances) {
      list.push({
        id: `inst-select-${inst.id}`,
        group: 'PROFILES',
        label: inst.name,
        meta: `${inst.mcVersion} · ${inst.loader.toUpperCase()}${selectedInstanceId === inst.id ? ' · SELECTED' : ''}`,
        icon: Play,
        run: () => {
          onSelectInstance(inst.id);
          if (launchState.state !== 'Running' && launchState.state !== 'Downloading') {
            onLaunchInstance(inst.id);
          } else {
            onSelectTab('home');
          }
          onClose();
        },
      });
    }

    if (SHOW_SIGNATURE_PACKS_IN_PALETTE) {
      list.push({
        id: 'nav-packs',
        group: 'NAV',
        label: 'SIGNATURE PACKS',
        meta: activeTab === 'packs' ? 'ACTIVE' : 'SECONDARY',
        icon: Boxes,
        run: () => {
          onSelectTab('packs');
          onClose();
        },
      });

      for (const pack of packs) {
        const installed = instances.find((i) => i.signaturePackId === pack.id);
        list.push({
          id: `pack-${pack.id}`,
          group: 'PACKS',
          label: pack.name,
          meta: `${pack.mcVersion} · ${pack.loader.toUpperCase()} · ${installed ? 'PLAY' : 'INSTALL'}`,
          icon: installed ? Play : Download,
          run: () => {
            onClose();
            if (installed) {
              onSelectInstance(installed.id);
              if (launchState.state !== 'Running' && launchState.state !== 'Downloading') {
                onLaunchInstance(installed.id);
              } else {
                onSelectTab('home');
              }
            } else {
              onSelectTab('packs');
              onInstallPack(pack);
            }
          },
        });
      }
    }

    const q = query.trim().toLowerCase();
    const matchesQuery = (item: PaletteItem) =>
      item.label.toLowerCase().includes(q) ||
      item.meta.toLowerCase().includes(q) ||
      item.group.toLowerCase().includes(q) ||
      Boolean(item.keywords && item.keywords.toLowerCase().includes(q));

    const isTqqTrigger =
      q === 'qq' ||
      q.includes('quintuplet') ||
      q.includes('nakano') ||
      (q.length >= 4 && ('quintuplets'.startsWith(q) || 'nakano'.startsWith(q)));

    if (isTqqTrigger) {
      return [
        {
          id: 'action-tqq-mode',
          group: 'ACTIONS',
          label: 'QUINTUPLETS MODE',
          meta: tqqEnabled ? 'ACTIVE · OFF' : 'HIDDEN · ON',
          icon: Sparkles,
          run: () => {
            onToggleTqqMode();
            onClose();
          },
        },
        ...list.filter(matchesQuery),
      ];
    }

    if (!q) return list;
    return list.filter(matchesQuery);
  }, [
    activeTab,
    instances,
    launchState.state,
    launcherLook,
    onClose,
    onInstallPack,
    onKillInstance,
    onLaunchInstance,
    onNewInstance,
    onOpenFolder,
    onOpenMsLogin,
    onSelectInstance,
    onSelectLauncherLook,
    onSelectTab,
    onToggleTqqMode,
    packs,
    query,
    selectedInstanceId,
    tqqEnabled,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const safeActiveIndex =
    items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (items.length === 0 ? 0 : (idx + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) =>
          items.length === 0 ? 0 : (idx - 1 + items.length) % items.length
        );
      } else if (e.key === 'Enter' && items[safeActiveIndex]) {
        e.preventDefault();
        items[safeActiveIndex].run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, items, safeActiveIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-[12vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bento-popover flex w-full max-w-[520px] flex-col overflow-hidden">
        <div className="flex items-center gap-2.5 border-b border-white/[0.09] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="SEARCH COMMANDS, PROFILES"
            className="w-full bg-transparent text-[12.5px] font-medium text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-[6px] border border-white/[0.12] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-white cursor-pointer"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
              NO MATCHES
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === safeActiveIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        selected ? 'text-white' : 'text-zinc-500'
                      }`}
                    />
                    <span className="truncate text-[12.5px] font-semibold">{item.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 tabular-nums">
                      {item.meta}
                    </span>
                    {selected && <CornerDownLeft className="h-3 w-3 text-zinc-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
