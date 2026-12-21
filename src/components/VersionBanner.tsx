import { useEffect, useState } from 'react';

interface VersionBannerProps {
  src: string;
  fallbackSrc?: string;
  alt?: string;
  scrim?: 'hero' | 'header' | 'thumb' | 'none';
  className?: string;
  imgClassName?: string;
}

const SCRIM_STYLES: Record<NonNullable<VersionBannerProps['scrim']>, string | null> = {
  hero:
    'linear-gradient(195deg, rgba(10,10,12,0.22) 0%, rgba(10,10,12,0.58) 48%, rgba(10,10,12,0.92) 84%, rgba(10,10,12,0.97) 100%)',
  header:
    'linear-gradient(180deg, rgba(10,10,12,0.18) 0%, rgba(10,10,12,0.52) 52%, rgba(10,10,12,0.96) 100%)',
  thumb:
    'linear-gradient(180deg, rgba(12,12,14,0.04) 0%, rgba(12,12,14,0.45) 100%)',
  none: null,
};

export function VersionBanner({
  src,
  fallbackSrc,
  alt = '',
  scrim = 'header',
  className = '',
  imgClassName = '',
}: VersionBannerProps) {
  const [activeSrc, setActiveSrc] = useState(src);
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(src);
    setTriedFallback(false);
    setFailed(false);
  }, [src, fallbackSrc]);

  if (failed || !activeSrc) return null;

  const gradient = SCRIM_STYLES[scrim];

  return (
    <div className={className} aria-hidden={alt === '' ? true : undefined}>
      <img
        src={activeSrc}
        alt={alt}
        onError={() => {
          if (!triedFallback && fallbackSrc && fallbackSrc !== activeSrc) {
            setTriedFallback(true);
            setActiveSrc(fallbackSrc);
          } else {
            setFailed(true);
          }
        }}
        className={`h-full w-full object-cover object-center ${imgClassName}`}
      />
      {gradient && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: gradient }}
        />
      )}
    </div>
  );
}
