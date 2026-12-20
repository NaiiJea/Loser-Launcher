import { resolveBackgroundSrc } from '../lib/tauri';
import type { BackgroundPreset, UiStyle } from '../types/launcher';

interface BackgroundLayerProps {
  preset: BackgroundPreset;
  customPath: string | null;
  blur: number;
  dim: number;
  uiStyle: UiStyle;
  isOverlayTab: boolean;
}

export function presetClassName(preset: BackgroundPreset): string {
  switch (preset) {
    case 'deep-freeze':
      return 'bg-preset-deep-freeze';
    case 'nether':
      return 'bg-preset-nether';
    case 'end':
      return 'bg-preset-end';
    case 'voxel-grid':
      return 'bg-preset-voxel-grid';
    case 'void':
    case 'custom':
    default:
      return 'bg-preset-void';
  }
}

export function BackgroundLayer({
  preset,
  customPath,
  blur,
  dim,
  uiStyle,
  isOverlayTab,
}: BackgroundLayerProps) {
  const customSrc = preset === 'custom' ? resolveBackgroundSrc(customPath) : null;
  const effectiveBlur =
    uiStyle === 'pixel'
      ? Math.max(0, blur)
      : Math.max(blur, isOverlayTab ? Math.min(24, Math.max(blur, 6)) : blur);
  const dimAlpha = Math.max(0.2, Math.min(0.85, dim / 100));

  return (
    <>
      <div
        className={`pointer-events-none fixed inset-0 transition-[filter,transform] duration-200 ${
          customSrc ? 'bg-cover bg-center bg-no-repeat' : presetClassName(preset)
        }`}
        style={{
          backgroundImage: customSrc ? `url("${customSrc}")` : undefined,
          filter: effectiveBlur > 0 ? `blur(${effectiveBlur}px)` : undefined,
          transform: effectiveBlur > 0 ? 'scale(1.04)' : undefined,
        }}
      />
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-200"
        style={{ backgroundColor: `rgba(5, 5, 8, ${customSrc ? dimAlpha : dimAlpha * 0.6})` }}
      />
    </>
  );
}
