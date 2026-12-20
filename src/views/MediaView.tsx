import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Copy, FolderOpen, X, Check } from 'lucide-react';
import { api, resolveBackgroundSrc } from '../lib/tauri';
import type { ScreenshotItem } from '../types/launcher';

interface MediaViewProps {
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

export function MediaView({ onNotify }: MediaViewProps) {
  const [items, setItems] = useState<ScreenshotItem[]>([]);
  const [filterInst, setFilterInst] = useState<string>('ALL');
  const [loading, setLoading] = useState(false);
  const [lightbox, setLightbox] = useState<ScreenshotItem | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setItems(await api.listScreenshots());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!lightbox) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const instanceNames = useMemo(() => {
    const names = Array.from(new Set(items.map((i) => i.instanceName)));
    return names.sort();
  }, [items]);

  const filtered = useMemo(() => {
    if (filterInst === 'ALL') return items;
    return items.filter((i) => i.instanceName === filterInst);
  }, [items, filterInst]);

  const handleCopy = async (shot: ScreenshotItem) => {
    try {
      await api.copyScreenshotToClipboard(shot.path);
      setCopied(true);
      onNotify('COPIED');
      window.setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'COPY FAILED', 'error');
    }
  };

  const handleReveal = async (shot: ScreenshotItem) => {
    try {
      await api.revealScreenshot(shot.path);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FAILED', 'error');
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center p-5 lg:p-7">
      <div className="glass-panel flex h-full w-full max-w-[1060px] flex-col rounded-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              MEDIA
            </h1>
            <span className="rounded bg-white/[0.07] px-2 py-0.5 font-mono-code text-[10px] text-zinc-400">
              {filtered.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              id="media-instance-filter"
              value={filterInst}
              onChange={(e) => setFilterInst(e.target.value)}
              className="glass-input h-8 rounded-lg px-2.5 font-mono-code text-[10.5px] uppercase tracking-wider"
              aria-label="Filter profile"
            >
              <option value="ALL">ALL PROFILES</option>
              {instanceNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.09] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100 cursor-pointer"
              aria-label="Refresh screenshots"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Gallery Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-500">
              NO SCREENSHOTS
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filtered.map((shot) => {
                const src = resolveBackgroundSrc(shot.path) ?? shot.path;
                return (
                  <button
                    key={`${shot.instanceId}-${shot.fileName}-${shot.timestampSecs}`}
                    type="button"
                    onClick={() => setLightbox(shot)}
                    className="ll-card group relative aspect-video overflow-hidden rounded-xl cursor-pointer hover:border-[var(--ll-accent)]/60 transition-colors"
                  >
                    <img
                      src={src}
                      alt={shot.fileName}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2.5 pt-6 opacity-95 group-hover:opacity-100">
                      <span className="truncate font-mono-code text-[10px] text-zinc-200">
                        {shot.fileName}
                      </span>
                      <span className="shrink-0 rounded bg-white/[0.12] px-1.5 py-[1px] font-mono-code text-[9px] uppercase tracking-wider text-zinc-200">
                        {shot.instanceName}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full-Bleed Dark Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-6 backdrop-blur-md"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="flex w-full max-w-[1000px] items-center justify-between gap-3 mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="truncate font-mono-code text-[12px] text-zinc-100">
                {lightbox.fileName}
              </span>
              <span className="shrink-0 rounded bg-white/[0.1] px-2 py-0.5 font-mono-code text-[9.5px] uppercase tracking-wider text-zinc-300">
                {lightbox.instanceName}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                id="lightbox-copy-btn"
                type="button"
                onClick={() => handleCopy(lightbox)}
                className="accent-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-3 font-mono-code text-[10.5px] font-bold uppercase tracking-wider cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'COPIED' : 'COPY'}
              </button>
              <button
                id="lightbox-folder-btn"
                type="button"
                onClick={() => handleReveal(lightbox)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.15] bg-white/[0.08] px-3 font-mono-code text-[10.5px] font-semibold uppercase tracking-wider text-zinc-100 hover:bg-white/[0.15] cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                FOLDER
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.15] text-zinc-300 hover:bg-white/[0.12] cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <img
            src={resolveBackgroundSrc(lightbox.path) ?? lightbox.path}
            alt={lightbox.fileName}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78vh] max-w-[92vw] rounded-lg border border-white/[0.1] object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
