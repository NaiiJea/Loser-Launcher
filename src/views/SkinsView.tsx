import { useEffect, useRef, useState } from 'react';
import { Upload, Trash2, Check, Loader2, User } from 'lucide-react';
import {
  SkinViewer,
  IdleAnimation,
  WalkingAnimation,
  RunningAnimation,
} from 'skinview3d';
import { api, isTauriRuntime, resolveBackgroundSrc } from '../lib/tauri';
import type { Account, SavedSkin } from '../types/launcher';

interface SkinsViewProps {
  activeAccount: Account | null;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

type AnimMode = 'idle' | 'walk' | 'run';
type SkinModel = 'classic' | 'slim';

export function SkinsView({ activeAccount, onNotify }: SkinsViewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [skins, setSkins] = useState<SavedSkin[]>([]);
  const [selectedSkin, setSelectedSkin] = useState<SavedSkin | null>(null);
  const [anim, setAnim] = useState<AnimMode>('idle');
  const [variant, setVariant] = useState<SkinModel>('classic');
  const [capeEnabled, setCapeEnabled] = useState(false);
  const [applying, setApplying] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);

  const activeSkinUrl = selectedSkin
    ? resolveBackgroundSrc(selectedSkin.path)
    : activeAccount
      ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}`
      : null;

  const loadSkins = async () => {
    const list = await api.listSavedSkins();
    setSkins(list);
    setSelectedSkin((prev) => {
      if (prev && list.some((s) => s.fileName === prev.fileName)) return prev;
      return null;
    });
  };

  useEffect(() => {
    loadSkins().catch(() => {});
  }, []);

  // Initialize skinview3d on a fresh canvas element and force WebGL context release on unmount
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const canvas = document.createElement('canvas');
    canvas.className = 'cursor-grab active:cursor-grabbing max-h-full max-w-full';
    stage.appendChild(canvas);

    let viewer: SkinViewer | null = null;
    try {
      viewer = new SkinViewer({
        canvas,
        width: 290,
        height: 350,
        skin: activeSkinUrl ?? undefined,
      });
      viewer.autoRotate = true;
      viewer.autoRotateSpeed = 0.55;
      viewer.zoom = 0.85;
      viewer.animation = new IdleAnimation();
      viewerRef.current = viewer;
      setWebglFallback(false);
    } catch {
      canvas.remove();
      setWebglFallback(true);
      return undefined;
    }

    return () => {
      viewerRef.current = null;
      if (viewer) {
        try {
          viewer.dispose();
          (viewer.renderer as unknown as { forceContextLoss?: () => void })?.forceContextLoss?.();
        } catch {
          // Ignore WebGL teardown errors
        }
      }
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync skin URL & model variant (also updates when switching activeAccount)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !activeSkinUrl) return;
    viewer
      .loadSkin(activeSkinUrl, { model: variant === 'slim' ? 'slim' : 'default' })
      .catch(() => {});
  }, [activeSkinUrl, variant]);

  // Sync animation
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (anim === 'walk') viewer.animation = new WalkingAnimation();
    else if (anim === 'run') viewer.animation = new RunningAnimation();
    else viewer.animation = new IdleAnimation();
  }, [anim]);

  // Sync cape toggle (procedural local texture avoids mc-heads.net CORS blocks)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (capeEnabled) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 32;
      const ctx = c.getContext('2d');
      if (ctx) {
        const accent =
          getComputedStyle(document.documentElement)
            .getPropertyValue('--ll-accent')
            .trim() || '#38bdf8';
        ctx.fillStyle = '#111216';
        ctx.fillRect(0, 0, 22, 17);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(1.5, 1.5, 9, 14);
        // Minimal geometric "L" emblem on cape back (x=1..11, y=1..17)
        ctx.fillStyle = accent;
        ctx.fillRect(4, 5, 2, 7);
        ctx.fillRect(4, 10, 5, 2);
        // Top/bottom bevel
        ctx.fillStyle = '#1e2028';
        ctx.fillRect(1, 0, 10, 1);
        ctx.fillRect(11, 0, 10, 1);
        viewer.loadCape(c.toDataURL('image/png')).catch(() => {});
      }
    } else {
      viewer.loadCape(null);
    }
  }, [capeEnabled]);

  const handleImport = async () => {
    if (isTauriRuntime()) {
      try {
        const native = await api.importSkin();
        if (native) {
          await loadSkins();
          setSelectedSkin(native);
          onNotify(`IMPORTED ${native.name}`);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'IMPORT FAILED', 'error');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        try {
          const added = await api.importSkin(null, { name: file.name, dataUrl: reader.result });
          if (added) {
            await loadSkins();
            setSelectedSkin(added);
            onNotify(`IMPORTED ${added.name}`);
          }
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'IMPORT FAILED', 'error');
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDelete = async (skin: SavedSkin) => {
    try {
      await api.deleteSkin(skin.fileName);
      const next = skins.filter((s) => s.fileName !== skin.fileName);
      setSkins(next);
      if (selectedSkin?.fileName === skin.fileName) {
        setSelectedSkin(null);
      }
      onNotify(`DELETED ${skin.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'DELETE FAILED', 'error');
    }
  };

  const handleApply = async () => {
    if (!selectedSkin) return;
    setApplying(true);
    try {
      const res = await api.applySkin(selectedSkin.path, variant);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center p-5 lg:p-7">
      <div className="glass-panel flex h-full w-full max-w-[1020px] flex-col rounded-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              SKINS
            </h1>
            <span className="truncate rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[10px] uppercase tracking-wider text-[var(--ll-accent)]">
              {selectedSkin?.name ?? activeAccount?.username ?? 'NONE'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png"
              onChange={handleBrowserFile}
              className="hidden"
            />
            <button
              id="skins-import-btn"
              type="button"
              onClick={handleImport}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              IMPORT
            </button>
            <button
              id="skins-apply-btn"
              type="button"
              disabled={!selectedSkin || applying}
              onClick={handleApply}
              className="accent-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-4 font-display text-[11px] font-bold uppercase tracking-[0.12em] disabled:opacity-50 cursor-pointer"
            >
              {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              APPLY
            </button>
          </div>
        </div>

        {/* 2-Column Body */}
        <div className="grid flex-1 min-h-0 grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
          {/* Left: Interactive 3D Viewer */}
          <div className="flex flex-col min-h-0 items-center justify-between p-4 lg:p-5 gap-3">
            <div className="ll-card relative flex flex-1 w-full max-w-[360px] items-center justify-center rounded-xl overflow-hidden min-h-[220px]">
              {webglFallback ? (
                <div className="flex flex-col items-center gap-3 text-zinc-500">
                  {selectedSkin || activeAccount ? (
                    <img
                      src={`https://mc-heads.net/body/${encodeURIComponent(
                        selectedSkin?.name ?? activeAccount?.username ?? 'Steve'
                      )}/160`}
                      alt={selectedSkin?.name ?? activeAccount?.username ?? 'Skin'}
                      style={{ imageRendering: 'pixelated' }}
                      className="h-44 object-contain"
                    />
                  ) : (
                    <User className="h-14 w-14" />
                  )}
                  <span className="font-mono-code text-[10px] uppercase tracking-widest">
                    2D FALLBACK
                  </span>
                </div>
              ) : (
                <div ref={stageRef} className="flex h-full w-full items-center justify-center" />
              )}
            </div>

            {/* Viewer Controls */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.09] bg-black/45 p-0.5">
                {(['idle', 'walk', 'run'] as AnimMode[]).map((m) => (
                  <button
                    key={m}
                    id={`skin-anim-${m}`}
                    type="button"
                    onClick={() => setAnim(m)}
                    className={`rounded-md px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider cursor-pointer ${
                      anim === m ? 'accent-btn' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.09] bg-black/45 p-0.5">
                {(['classic', 'slim'] as SkinModel[]).map((v) => (
                  <button
                    key={v}
                    id={`skin-model-${v}`}
                    type="button"
                    onClick={() => setVariant(v)}
                    className={`rounded-md px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider cursor-pointer ${
                      variant === v ? 'accent-btn' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>

              <button
                id="skin-cape-toggle"
                type="button"
                onClick={() => setCapeEnabled((c) => !c)}
                className={`h-7 rounded-lg border px-2.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider cursor-pointer ${
                  capeEnabled ? 'accent-tint' : 'border-white/[0.09] text-zinc-500 hover:text-zinc-200'
                }`}
              >
                CAPE
              </button>
            </div>
          </div>

          {/* Right: Wardrobe Grid */}
          <div className="flex flex-col min-h-0 p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                WARDROBE
              </span>
              <span className="font-mono-code text-[10px] text-zinc-500">{skins.length}</span>
            </div>

            {skins.length === 0 ? (
              <div className="flex flex-1 items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.14em] text-zinc-500">
                NO SKINS
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 overflow-y-auto pr-1">
                {skins.map((skin) => {
                  const active = selectedSkin?.fileName === skin.fileName;
                  return (
                    <div
                      key={skin.fileName}
                      onClick={() => {
                        setSelectedSkin((prev) =>
                          prev?.fileName === skin.fileName ? null : skin
                        );
                      }}
                      className={`group relative flex flex-col items-center gap-2 rounded-xl p-3 cursor-pointer transition-all ${
                        active ? 'll-card-active' : 'll-card hover:border-white/[0.18]'
                      }`}
                    >
                      <img
                        src={`https://mc-heads.net/avatar/${encodeURIComponent(skin.name)}/64`}
                        alt={skin.name}
                        style={{ imageRendering: 'pixelated' }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src =
                            resolveBackgroundSrc(skin.path) ?? '';
                        }}
                        className="h-14 w-14 rounded-lg border border-white/[0.1] bg-black/50 object-cover"
                      />
                      <span className="w-full truncate text-center font-mono-code text-[10.5px] font-medium text-zinc-200">
                        {skin.name}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(skin);
                        }}
                        className="absolute right-1.5 top-1.5 hidden h-6 w-6 items-center justify-center rounded bg-black/75 text-zinc-400 hover:text-[#EF4444] group-hover:flex cursor-pointer"
                        aria-label="Delete skin"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
