import type { Instance, JavaInstallation, ModLoaderKind } from '../types/launcher';

export function expectedJavaMajorForInstance(
  mcVersion: string,
  loader: ModLoaderKind,
  javaMajorOverride?: number | null
): number {
  if (javaMajorOverride) return javaMajorOverride;
  const parts = mcVersion.split('.').map((n) => Number.parseInt(n, 10));
  let base = 21;
  if (parts[0] >= 26) base = 25;
  else if (parts[0] === 1 && (parts[1] ?? 0) <= 16) base = 8;
  else if (parts[0] === 1 && (parts[1] ?? 0) <= 20 && (parts[2] ?? 0) < 5) base = 17;
  if (loader === 'Ornithe') return Math.max(base, 17);
  return base;
}

export interface JavaMismatchHint {
  selectedMajor: number;
  expectedMajor: number;
  source: 'instance' | 'global';
}

function findRuntimeByPath(
  runtimes: JavaInstallation[],
  targetPath: string
): JavaInstallation | null {
  const exact = runtimes.find((j) => j.path.trim() === targetPath);
  if (exact) return exact;
  const lower = targetPath.toLowerCase();
  return runtimes.find((j) => j.path.trim().toLowerCase() === lower) ?? null;
}

export function getJavaMismatchHint(
  instance: Instance | null,
  globalJavaPathOverride: string | null | undefined,
  runtimes: JavaInstallation[]
): JavaMismatchHint | null {
  if (!instance) return null;
  const instOverride = instance.javaPathOverride?.trim();
  const globalOverride = globalJavaPathOverride?.trim();
  const activePath = instOverride || globalOverride;
  if (!activePath) return null;

  const matched = findRuntimeByPath(runtimes, activePath);
  if (!matched) return null;

  const expectedMajor = expectedJavaMajorForInstance(
    instance.mcVersion,
    instance.loader,
    instance.javaMajorOverride
  );
  if (matched.majorVersion === expectedMajor) return null;

  return {
    selectedMajor: matched.majorVersion,
    expectedMajor,
    source: instOverride ? 'instance' : 'global',
  };
}
