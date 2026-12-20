import thumb189 from '../assets/versions/1_8_9.webp?inline';
import thumb116 from '../assets/versions/1_16.webp?inline';
import thumb120 from '../assets/versions/1_20.webp?inline';
import thumb121 from '../assets/versions/1_21.webp?inline';
import thumb26x from '../assets/versions/26_x.webp?inline';

export interface VersionThumbnail {
  src: string;
  era: string;
}

export function getVersionThumbnail(mcVersion: string): VersionThumbnail {
  const clean = (mcVersion || '').trim().toLowerCase();

  // Modern 2026+ releases (26.x, 27.x, etc.)
  const majorMatch = clean.match(/^(\d+)\./);
  if (majorMatch) {
    const major = Number(majorMatch[1]);
    if (major >= 26) {
      return { src: thumb26x, era: '2026' };
    }
    if (major === 1) {
      const minorMatch = clean.match(/^1\.(\d+)/);
      const minor = minorMatch ? Number(minorMatch[1]) : 0;
      if (minor >= 21) return { src: thumb121, era: '1.21' };
      if (minor === 20) return { src: thumb120, era: '1.20' };
      if (minor >= 12) return { src: thumb116, era: 'NETHER' };
      return { src: thumb189, era: 'CLASSIC' };
    }
  }

  if (clean.startsWith('b') || clean.startsWith('a') || clean.startsWith('c') || clean.startsWith('rd')) {
    return { src: thumb189, era: 'CLASSIC' };
  }

  return { src: thumb26x, era: '2026' };
}

export const QUICK_VERSION_THUMBNAILS = [
  { id: '1.8.9', label: '1.8.9', era: 'CLASSIC', src: thumb189 },
  { id: '1.20.4', label: '1.20.4', era: '1.20', src: thumb120 },
  { id: '1.21.4', label: '1.21.4', era: '1.21', src: thumb121 },
  { id: '1.21.11', label: '1.21.11', era: '1.21', src: thumb121 },
  { id: '26.4.1', label: '26.4.1', era: '2026', src: thumb26x },
] as const;
