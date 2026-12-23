import type { CSSProperties } from 'react';

export type LauncherLookId = 'obsidian' | 'frosted' | 'classic';

export interface LauncherLookOption {
  id: LauncherLookId;
  name: string;
  description: string;
}

export const LAUNCHER_LOOKS: LauncherLookOption[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Studio',
    description: 'Deep matte charcoal, crisp hairline borders, high contrast',
  },
  {
    id: 'frosted',
    name: 'Frosted Slate',
    description: 'Translucent panels, subtle blur, soft light edges',
  },
  {
    id: 'classic',
    name: 'Classic Block',
    description: 'Sharp corners, retro framing, clear button hierarchy',
  },
];

export const DEFAULT_LAUNCHER_LOOK: LauncherLookId = 'obsidian';
export const LAUNCHER_LOOK_KEY = 'loser.ui.look';

export function isLauncherLookId(value: string | null | undefined): value is LauncherLookId {
  return LAUNCHER_LOOKS.some((look) => look.id === value);
}

export function readStoredLauncherLook(): LauncherLookId {
  try {
    const raw = window.localStorage.getItem(LAUNCHER_LOOK_KEY);
    if (isLauncherLookId(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LAUNCHER_LOOK;
}

export function saveStoredLauncherLook(id: LauncherLookId): void {
  try {
    window.localStorage.setItem(LAUNCHER_LOOK_KEY, id);
  } catch {
    // ignore storage errors
  }
}

interface TonePalette {
  a: string;
  b: string;
  c: string;
  accentLine: string;
}

const TONE_PALETTES: readonly TonePalette[] = [
  {
    a: 'rgba(148, 163, 184, 0.22)',
    b: 'rgba(51, 65, 85, 0.28)',
    c: 'rgba(15, 23, 42, 0.55)',
    accentLine: 'rgba(203, 213, 225, 0.12)',
  },
  {
    a: 'rgba(161, 161, 170, 0.20)',
    b: 'rgba(63, 63, 70, 0.30)',
    c: 'rgba(24, 24, 27, 0.58)',
    accentLine: 'rgba(228, 228, 231, 0.11)',
  },
  {
    a: 'rgba(120, 144, 156, 0.24)',
    b: 'rgba(55, 71, 79, 0.30)',
    c: 'rgba(18, 26, 30, 0.56)',
    accentLine: 'rgba(176, 190, 197, 0.12)',
  },
  {
    a: 'rgba(134, 158, 144, 0.20)',
    b: 'rgba(46, 64, 54, 0.28)',
    c: 'rgba(16, 23, 19, 0.58)',
    accentLine: 'rgba(187, 209, 196, 0.11)',
  },
  {
    a: 'rgba(156, 144, 134, 0.20)',
    b: 'rgba(68, 60, 52, 0.28)',
    c: 'rgba(24, 21, 18, 0.58)',
    accentLine: 'rgba(214, 206, 198, 0.11)',
  },
  {
    a: 'rgba(139, 148, 176, 0.22)',
    b: 'rgba(49, 58, 82, 0.28)',
    c: 'rgba(16, 20, 32, 0.58)',
    accentLine: 'rgba(199, 207, 230, 0.12)',
  },
];

function hashKey(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Generates pure-CSS custom properties for subtle procedural surface gradients.
 * Requires zero external or local image assets.
 */
export function getSurfaceToneStyle(seed: string): CSSProperties {
  const clean = seed.trim().toLowerCase() || 'default';
  const palette = TONE_PALETTES[hashKey(clean) % TONE_PALETTES.length];
  return {
    '--tone-a': palette.a,
    '--tone-b': palette.b,
    '--tone-c': palette.c,
    '--tone-line': palette.accentLine,
  } as CSSProperties;
}
