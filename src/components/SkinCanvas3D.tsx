import { useEffect, useRef, useState } from 'react';
import { IdleAnimation, SkinViewer } from 'skinview3d';

interface SkinCanvas3DProps {
  username: string;
  className?: string;
}

export function SkinCanvas3D({ username, className = '' }: SkinCanvas3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const safeName = (username || 'Steve').trim() || 'Steve';
  const skinUrl = `https://mc-heads.net/skin/${encodeURIComponent(safeName)}`;
  const bodyFallbackUrl = `https://mc-heads.net/body/${encodeURIComponent(safeName)}/180`;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const initialW = Math.max(180, Math.round(container.clientWidth || 300));
    const initialH = Math.max(200, Math.round(container.clientHeight || 320));

    let viewer: SkinViewer | null = null;
    try {
      viewer = new SkinViewer({
        canvas,
        width: initialW,
        height: initialH,
        skin: skinUrl,
      });
      viewer.autoRotate = true;
      viewer.autoRotateSpeed = 0.35;
      viewer.zoom = 0.78;
      viewer.animation = new IdleAnimation();
      viewer.camera.position.set(16, 12, 34);
      viewerRef.current = viewer;
      setWebglFallback(false);
    } catch {
      setWebglFallback(true);
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !viewer) return;
      const w = Math.max(160, Math.round(entry.contentRect.width));
      const h = Math.max(180, Math.round(entry.contentRect.height));
      viewer.setSize(w, h);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (viewer) {
        viewer.dispose();
      }
      viewerRef.current = null;
    };
    // Only recreate viewer when mounting/unmounting; skin updates happen in the next effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.loadSkin(skinUrl).catch(() => {});
  }, [skinUrl]);

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden ${className}`}
    >
      {webglFallback ? (
        <img
          src={bodyFallbackUrl}
          alt={safeName}
          className="h-[78%] max-h-[280px] w-auto object-contain select-none drop-shadow-[0_18px_28px_rgba(0,0,0,0.75)]"
          style={{ imageRendering: 'pixelated' }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          className="block h-full w-full cursor-grab active:cursor-grabbing"
          aria-label={`3D skin preview for ${safeName}`}
        />
      )}
    </div>
  );
}
