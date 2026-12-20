interface LoserLogoProps {
  className?: string;
}

export function LoserLogo({ className = 'h-5 w-5' }: LoserLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* Sculpted vertical pillar with top-right chamfer */}
      <polygon points="7,4.5 13,4.5 14.5,6 14.5,21.5 7,21.5" fill="var(--ll-accent)" />
      <polygon points="13,4.5 14.5,6 14.5,21.5 13,20" fill="var(--ll-accent-active)" opacity="0.85" />

      {/* Stepped horizontal base arm */}
      <polygon points="7,20 24.5,20 26,21.5 26,27.5 8.5,27.5 7,26" fill="var(--ll-accent-active)" />
      <polygon points="7,20 24.5,20 23,21.5 7,21.5" fill="var(--ll-accent-hover)" />

      {/* Upper-right voxel notch accent */}
      <rect
        x="18"
        y="7.5"
        width="7.5"
        height="7.5"
        rx="1"
        fill="var(--ll-accent)"
        fillOpacity="0.16"
        stroke="var(--ll-accent)"
        strokeOpacity="0.55"
        strokeWidth="1.2"
      />
      <rect x="20" y="9.5" width="3.5" height="3.5" rx="0.5" fill="var(--ll-accent)" opacity="0.9" />
    </svg>
  );
}
