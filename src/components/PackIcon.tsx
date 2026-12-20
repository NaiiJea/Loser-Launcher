interface PackIconProps {
  packId: string;
  size?: number;
  className?: string;
}

export function PackIcon({ packId, size = 36, className = '' }: PackIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {packId === 'loser-pvp-1-8-9' && (
        <>
          {/* Diamond crest backdrop */}
          <polygon
            points="20,3 37,20 20,37 3,20"
            fill="var(--ll-accent)"
            fillOpacity="0.09"
            stroke="var(--ll-accent)"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
          {/* Crossed twin voxel swords */}
          <g stroke="var(--ll-accent)" strokeLinecap="square" strokeWidth="2.4">
            <line x1="12" y1="28" x2="27" y2="13" />
            <line x1="28" y1="28" x2="13" y2="13" opacity="0.72" />
          </g>
          {/* Crossguards */}
          <line x1="11.5" y1="23" x2="17" y2="28.5" stroke="var(--ll-accent-hover)" strokeWidth="2" />
          <line x1="28.5" y1="23" x2="23" y2="28.5" stroke="var(--ll-accent-active)" strokeWidth="2" />
          {/* Pommels */}
          <rect x="9.5" y="28.5" width="3" height="3" fill="var(--ll-accent-hover)" />
          <rect x="27.5" y="28.5" width="3" height="3" fill="var(--ll-accent-active)" />
          {/* Blade tips */}
          <polygon points="27,10.5 29.5,10.5 29.5,13 26.5,13.5" fill="var(--ll-accent-hover)" />
          <polygon points="13,10.5 10.5,10.5 10.5,13 13.5,13.5" fill="var(--ll-accent-active)" />
        </>
      )}

      {packId === 'loser-modern-pvp' && (
        <>
          {/* Outer faceted End Crystal ring */}
          <polygon
            points="20,3.5 34,20 20,36.5 6,20"
            fill="var(--ll-accent)"
            fillOpacity="0.08"
            stroke="var(--ll-accent)"
            strokeOpacity="0.5"
            strokeWidth="1.4"
          />
          {/* Inner sharp crystal prism */}
          <polygon points="20,8 28.5,20 20,32 11.5,20" fill="var(--ll-accent)" fillOpacity="0.22" stroke="var(--ll-accent)" strokeWidth="1.6" />
          {/* Center vertical blade core */}
          <polygon points="20,11 23,20 20,29 17,20" fill="var(--ll-accent-hover)" />
          {/* Side orbiting crystal shards */}
          <rect x="5" y="18.5" width="3" height="3" fill="var(--ll-accent)" opacity="0.65" transform="rotate(45 6.5 20)" />
          <rect x="32" y="18.5" width="3" height="3" fill="var(--ll-accent)" opacity="0.65" transform="rotate(45 33.5 20)" />
        </>
      )}

      {packId === 'loser-smp-plus' && (
        <>
          {/* Hanging chain */}
          <line x1="20" y1="3" x2="20" y2="9" stroke="var(--ll-accent)" strokeOpacity="0.6" strokeWidth="1.8" strokeDasharray="2 2" />
          {/* Lantern cap & base */}
          <rect x="14.5" y="9.5" width="11" height="2.8" fill="var(--ll-accent-active)" />
          <rect x="13" y="25.5" width="14" height="3" fill="var(--ll-accent-active)" />
          {/* Lantern frame */}
          <rect
            x="13"
            y="12.3"
            width="14"
            height="13.2"
            rx="1"
            fill="var(--ll-accent)"
            fillOpacity="0.18"
            stroke="var(--ll-accent)"
            strokeWidth="1.6"
          />
          {/* Glowing hearth core */}
          <rect x="16.8" y="15.5" width="6.4" height="6.8" fill="var(--ll-accent-hover)" />
          {/* Isometric voxel plinth */}
          <polygon points="20,29.5 31,33.5 20,37.5 9,33.5" fill="var(--ll-accent)" fillOpacity="0.2" stroke="var(--ll-accent)" strokeOpacity="0.55" strokeWidth="1.2" />
        </>
      )}

      {packId === 'loser-lite' && (
        <>
          {/* Minimalist octagonal speed bezel */}
          <polygon
            points="13,4 27,4 36,13 36,27 27,36 13,36 4,27 4,13"
            fill="var(--ll-accent)"
            fillOpacity="0.08"
            stroke="var(--ll-accent)"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
          {/* Sharp turbo lightning bolt */}
          <polygon
            points="22.5,7.5 11.5,21.5 19.5,21.5 17.5,32.5 28.5,18.5 20.5,18.5"
            fill="var(--ll-accent-hover)"
          />
          {/* Side speed chevrons */}
          <polyline points="8.5,16 11.5,19 8.5,22" stroke="var(--ll-accent-active)" strokeWidth="1.4" opacity="0.65" />
          <polyline points="31.5,16 28.5,19 31.5,22" stroke="var(--ll-accent-active)" strokeWidth="1.4" opacity="0.65" />
        </>
      )}

      {packId !== 'loser-pvp-1-8-9' &&
        packId !== 'loser-modern-pvp' &&
        packId !== 'loser-smp-plus' &&
        packId !== 'loser-lite' && (
          <>
            <polygon points="20,5 34,13 20,21 6,13" fill="var(--ll-accent)" fillOpacity="0.9" />
            <polygon points="6,13 20,21 20,35 6,27" fill="var(--ll-accent-active)" fillOpacity="0.65" />
            <polygon points="20,21 34,13 34,27 20,35" fill="var(--ll-accent)" fillOpacity="0.35" />
          </>
        )}
    </svg>
  );
}
