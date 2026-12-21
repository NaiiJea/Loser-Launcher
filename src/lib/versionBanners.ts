export interface VersionBannerInfo {
  src: string;
  fallbackSrc: string;
  subtitle: string;
}

export function getVersionBanner(mcVersion: string): VersionBannerInfo {
  const clean = (mcVersion || '').trim().toLowerCase();

  const majorMatch = clean.match(/^(\d+)\./);
  if (majorMatch) {
    const major = Number(majorMatch[1]);
    if (major >= 26) {
      return {
        src: '/banners/26.jpg',
        fallbackSrc: '/banners/default.jpg',
        subtitle: 'Tiny Takeover',
      };
    }
    if (major === 1) {
      const minorMatch = clean.match(/^1\.(\d+)/);
      const minor = minorMatch ? Number(minorMatch[1]) : 0;
      if (minor >= 21) {
        return {
          src: '/banners/1.21.jpg',
          fallbackSrc: '/banners/default.jpg',
          subtitle: 'Tricky Trials',
        };
      }
      if (minor === 20) {
        return {
          src: '/banners/1.20.jpg',
          fallbackSrc: '/banners/default.jpg',
          subtitle: 'Trails & Tales',
        };
      }
      if (minor === 19) {
        return {
          src: '/banners/1.19.jpg',
          fallbackSrc: '/banners/default.jpg',
          subtitle: 'The Wild Update',
        };
      }
      if (minor === 8 || minor === 13) {
        return {
          src: '/banners/1.8.jpg',
          fallbackSrc: '/banners/default.jpg',
          subtitle: 'Bountiful Update',
        };
      }
    }
  }

  return {
    src: '/banners/default.jpg',
    fallbackSrc: '/banners/default.jpg',
    subtitle: 'Minecraft',
  };
}
