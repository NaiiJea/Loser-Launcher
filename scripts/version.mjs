import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_URL = 'https://github.com/NaiiJea/Loser-Launcher';
const PACKAGE_NAME = 'loser-launcher';

const FILES = {
  packageJson: path.join(ROOT, 'package.json'),
  packageLock: path.join(ROOT, 'package-lock.json'),
  releasePleaseManifest: path.join(ROOT, '.release-please-manifest.json'),
  tauriConf: path.join(ROOT, 'src-tauri', 'tauri.conf.json'),
  cargoToml: path.join(ROOT, 'src-tauri', 'Cargo.toml'),
  cargoLock: path.join(ROOT, 'src-tauri', 'Cargo.lock'),
  tauriTs: path.join(ROOT, 'src', 'lib', 'tauri.ts'),
  changelog: path.join(ROOT, 'CHANGELOG.md'),
};

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function getCargoTomlVersion(content) {
  const pkgMatch = content.match(/^\[package\][\s\S]*?(?=^\[|(?![\s\S]))/m);
  const section = pkgMatch ? pkgMatch[0] : content;
  const verMatch = section.match(/^version\s*=\s*"([^"]+)"/m);
  return verMatch ? verMatch[1] : null;
}

function setCargoTomlVersion(content, nextVersion) {
  const pkgMatch = content.match(/^\[package\][\s\S]*?(?=^\[|(?![\s\S]))/m);
  if (!pkgMatch || pkgMatch.index == null) {
    throw new Error('Could not locate [package] section in src-tauri/Cargo.toml');
  }
  const section = pkgMatch[0];
  if (!/^version\s*=\s*"([^"]+)"/m.test(section)) {
    throw new Error('Could not locate version field in [package] section of src-tauri/Cargo.toml');
  }
  const updatedSection = section.replace(/^version\s*=\s*"([^"]+)"/m, `version = "${nextVersion}"`);
  return content.slice(0, pkgMatch.index) + updatedSection + content.slice(pkgMatch.index + section.length);
}

function getCargoLockVersion(content) {
  const re = new RegExp(
    `^\\[\\[package\\]\\]\\r?\\nname\\s*=\\s*"${PACKAGE_NAME}"\\r?\\nversion\\s*=\\s*"([^"]+)"`,
    'm'
  );
  const match = content.match(re);
  return match ? match[1] : null;
}

function setCargoLockVersion(content, nextVersion) {
  const re = new RegExp(
    `^(\\[\\[package\\]\\]\\r?\\nname\\s*=\\s*"${PACKAGE_NAME}"\\r?\\nversion\\s*=\\s*")([^"]+)(")`,
    'm'
  );
  if (!re.test(content)) {
    throw new Error(`Could not locate ${PACKAGE_NAME} package entry in src-tauri/Cargo.lock`);
  }
  return content.replace(re, `$1${nextVersion}$3`);
}

function syncCargoLockToCargoToml() {
  const cargoToml = fs.readFileSync(FILES.cargoToml, 'utf8');
  const targetVersion = getCargoTomlVersion(cargoToml);
  if (!targetVersion) {
    throw new Error('Could not locate version field in src-tauri/Cargo.toml');
  }
  const cargoLock = fs.readFileSync(FILES.cargoLock, 'utf8');
  const currentLockVersion = getCargoLockVersion(cargoLock);
  if (!currentLockVersion) {
    throw new Error(`Could not locate ${PACKAGE_NAME} package entry in src-tauri/Cargo.lock`);
  }
  if (currentLockVersion === targetVersion) {
    return { version: targetVersion, updated: false };
  }
  const nextLock = setCargoLockVersion(cargoLock, targetVersion);
  fs.writeFileSync(FILES.cargoLock, nextLock, 'utf8');
  return { version: targetVersion, updated: true, previous: currentLockVersion };
}

function setTauriFallbackVersion(content, nextVersion) {
  const re = /(const APP_FALLBACK_VERSION\s*=\s*[\s\S]*?:\s*')([^']+)(')/;
  if (!re.test(content)) return null;
  return content.replace(re, `$1${nextVersion}$3`);
}

function readAllVersions() {
  const pkg = readJson(FILES.packageJson);
  const lock = readJson(FILES.packageLock);
  const tauri = readJson(FILES.tauriConf);
  const cargoToml = fs.readFileSync(FILES.cargoToml, 'utf8');
  const cargoLock = fs.readFileSync(FILES.cargoLock, 'utf8');

  const entries = [
    { label: 'package.json', version: pkg.version ?? null },
    { label: 'package-lock.json', version: lock.version ?? null },
    { label: 'package-lock.json (packages[""])', version: lock.packages?.['']?.version ?? null },
    { label: 'src-tauri/tauri.conf.json', version: tauri.version ?? null },
    { label: 'src-tauri/Cargo.toml ([package])', version: getCargoTomlVersion(cargoToml) },
    { label: `src-tauri/Cargo.lock (${PACKAGE_NAME})`, version: getCargoLockVersion(cargoLock) },
  ];

  if (fs.existsSync(FILES.releasePleaseManifest)) {
    const rp = readJson(FILES.releasePleaseManifest);
    entries.push({
      label: '.release-please-manifest.json (".")',
      version: rp['.'] ?? null,
    });
  }

  return entries;
}

function assertInSync(expectedTag = null) {
  const entries = readAllVersions();
  const unique = new Set(entries.map((e) => e.version));
  const ok = unique.size === 1 && entries[0].version != null;

  if (!ok) {
    console.error('Version mismatch detected across manifests:');
    for (const e of entries) {
      console.error(`  - ${e.label}: ${e.version ?? '<missing>'}`);
    }
    process.exit(1);
  }

  const version = entries[0].version;
  if (!SEMVER_RE.test(version)) {
    console.error(`Invalid SemVer version "${version}" in manifests.`);
    process.exit(1);
  }

  if (expectedTag != null) {
    const normalized = expectedTag.replace(/^v/, '');
    if (normalized !== version) {
      console.error(`Tag "${expectedTag}" does not match manifest version "${version}".`);
      process.exit(1);
    }
  }

  return { version, entries };
}

function computeNextVersion(current, target) {
  if (target === 'patch' || target === 'minor' || target === 'major') {
    const m = current.match(SEMVER_RE);
    if (!m) throw new Error(`Cannot bump non-SemVer version "${current}"`);
    let major = Number(m[1]);
    let minor = Number(m[2]);
    let patch = Number(m[3]);
    if (target === 'major') {
      major += 1;
      minor = 0;
      patch = 0;
    } else if (target === 'minor') {
      minor += 1;
      patch = 0;
    } else {
      patch += 1;
    }
    return `${major}.${minor}.${patch}`;
  }

  const cleaned = target.replace(/^v/, '');
  if (!SEMVER_RE.test(cleaned)) {
    throw new Error(`Invalid bump target "${target}". Use patch, minor, major, or X.Y.Z.`);
  }
  return cleaned;
}

function updateChangelog(prevVersion, nextVersion) {
  if (!fs.existsSync(FILES.changelog)) return false;
  let content = fs.readFileSync(FILES.changelog, 'utf8');
  const today = new Date().toISOString().slice(0, 10);

  const unreleasedHeaderRe = /^## \[Unreleased\]\r?\n/m;
  if (!unreleasedHeaderRe.test(content)) return false;

  const headerMatch = content.match(unreleasedHeaderRe);
  const insertPos = headerMatch.index + headerMatch[0].length;
  const rest = content.slice(insertPos);
  const nextSectionMatch = rest.match(/^## \[/m);
  const unreleasedBody = (nextSectionMatch ? rest.slice(0, nextSectionMatch.index) : rest).trim();
  const afterUnreleased = nextSectionMatch ? rest.slice(nextSectionMatch.index) : '';

  const promotedBody = unreleasedBody || '### Changed\n\n- Maintenance release.\n';
  content =
    content.slice(0, headerMatch.index) +
    `## [Unreleased]\n\n## [${nextVersion}] - ${today}\n\n${promotedBody}\n\n` +
    afterUnreleased;

  const unreleasedLinkRe = /^\[Unreleased\]:\s*.+$/m;
  const newUnreleasedLink = `[Unreleased]: ${REPO_URL}/compare/v${nextVersion}...HEAD`;
  const newVersionLink = `[${nextVersion}]: ${REPO_URL}/compare/v${prevVersion}...v${nextVersion}`;

  if (unreleasedLinkRe.test(content)) {
    content = content.replace(unreleasedLinkRe, `${newUnreleasedLink}\n${newVersionLink}`);
  } else {
    content = `${content.trimEnd()}\n\n${newUnreleasedLink}\n${newVersionLink}\n`;
  }

  fs.writeFileSync(FILES.changelog, content, 'utf8');
  return true;
}

function parseCheckArgs(args) {
  let tag = null;
  let sync = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--sync') {
      sync = true;
    } else if (args[i] === '--tag') {
      tag = args[i + 1] ?? null;
      if (!tag) throw new Error('Missing value for --tag');
      i += 1;
    } else if (args[i].startsWith('--tag=')) {
      tag = args[i].slice('--tag='.length);
    } else {
      throw new Error(`Unknown option: ${args[i]}`);
    }
  }
  return { tag, sync };
}

function parseBumpArgs(args) {
  let dryRun = false;
  let commit = false;
  let target = null;
  for (const arg of args) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--commit') commit = true;
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (!target) target = arg;
    else throw new Error(`Unexpected extra argument: ${arg}`);
  }
  if (!target) {
    throw new Error('Usage: node scripts/version.mjs bump <patch|minor|major|X.Y.Z> [--dry-run] [--commit]');
  }
  return { target, dryRun, commit };
}

function runCheck(args) {
  const { tag, sync } = parseCheckArgs(args);
  if (sync) {
    const res = syncCargoLockToCargoToml();
    if (res.updated) {
      console.log(`Synced src-tauri/Cargo.lock (${PACKAGE_NAME}): ${res.previous} -> ${res.version}`);
    }
  }
  const { version, entries } = assertInSync(tag);
  console.log(`Versions in sync: ${version}${tag ? ` (matches tag ${tag})` : ''}`);
  for (const e of entries) {
    console.log(`  - ${e.label}: ${e.version}`);
  }
}

function runSync() {
  const res = syncCargoLockToCargoToml();
  if (res.updated) {
    console.log(`Synced src-tauri/Cargo.lock (${PACKAGE_NAME}): ${res.previous} -> ${res.version}`);
  } else {
    console.log(`src-tauri/Cargo.lock (${PACKAGE_NAME}) already matches Cargo.toml (${res.version})`);
  }
  const { version, entries } = assertInSync();
  console.log(`Versions in sync: ${version}`);
  for (const e of entries) {
    console.log(`  - ${e.label}: ${e.version}`);
  }
}

function runBump(args) {
  const { target, dryRun, commit } = parseBumpArgs(args);
  const { version: prev } = assertInSync();
  const next = computeNextVersion(prev, target);

  console.log(`${prev} -> ${next}`);
  if (dryRun) {
    console.log('(dry-run: no files modified)');
    return;
  }

  // Update JSON manifests
  const pkg = readJson(FILES.packageJson);
  pkg.version = next;
  writeJson(FILES.packageJson, pkg);

  const lock = readJson(FILES.packageLock);
  lock.version = next;
  if (lock.packages?.['']) {
    lock.packages[''].version = next;
  }
  writeJson(FILES.packageLock, lock);

  const tauri = readJson(FILES.tauriConf);
  tauri.version = next;
  writeJson(FILES.tauriConf, tauri);

  // Update Cargo.toml & Cargo.lock
  const cargoToml = fs.readFileSync(FILES.cargoToml, 'utf8');
  fs.writeFileSync(FILES.cargoToml, setCargoTomlVersion(cargoToml, next), 'utf8');

  const cargoLock = fs.readFileSync(FILES.cargoLock, 'utf8');
  fs.writeFileSync(FILES.cargoLock, setCargoLockVersion(cargoLock, next), 'utf8');

  // Update fallback literal in src/lib/tauri.ts if present
  let updatedTauriTs = false;
  if (fs.existsSync(FILES.tauriTs)) {
    const tauriTs = fs.readFileSync(FILES.tauriTs, 'utf8');
    const nextTauriTs = setTauriFallbackVersion(tauriTs, next);
    if (nextTauriTs && nextTauriTs !== tauriTs) {
      fs.writeFileSync(FILES.tauriTs, nextTauriTs, 'utf8');
      updatedTauriTs = true;
    }
  }

  // Update CHANGELOG.md if present
  const updatedChangelog = updateChangelog(prev, next);

  const touched = [
    'package.json',
    'package-lock.json',
    'src-tauri/tauri.conf.json',
    'src-tauri/Cargo.toml',
    'src-tauri/Cargo.lock',
  ];

  if (fs.existsSync(FILES.releasePleaseManifest)) {
    const rp = readJson(FILES.releasePleaseManifest);
    rp['.'] = next;
    writeJson(FILES.releasePleaseManifest, rp);
    touched.push('.release-please-manifest.json');
  }

  if (updatedTauriTs) touched.push('src/lib/tauri.ts');
  if (updatedChangelog) touched.push('CHANGELOG.md');

  console.log(`Updated: ${touched.join(', ')}`);

  if (commit) {
    execFileSync('git', ['add', ...touched], { cwd: ROOT, stdio: 'inherit' });
    execFileSync('git', ['commit', '-m', `chore(release): v${next}`], { cwd: ROOT, stdio: 'inherit' });
    execFileSync('git', ['tag', '-a', `v${next}`, '-m', `Release v${next}`], { cwd: ROOT, stdio: 'inherit' });
    console.log(`\nCreated commit and annotated tag v${next}. Push with:`);
    console.log('  git push origin main --follow-tags');
  } else {
    console.log('\nNext steps:');
    console.log(`  git add ${touched.join(' ')}`);
    console.log(`  git commit -m "chore(release): v${next}"`);
    console.log(`  git tag -a v${next} -m "Release v${next}"`);
    console.log('  git push origin main --follow-tags');
  }
}

try {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'check') {
    runCheck(rest);
  } else if (command === 'sync') {
    runSync();
  } else if (command === 'bump') {
    runBump(rest);
  } else {
    console.error('Usage:');
    console.error('  node scripts/version.mjs check [--sync] [--tag vX.Y.Z]');
    console.error('  node scripts/version.mjs sync');
    console.error('  node scripts/version.mjs bump <patch|minor|major|X.Y.Z> [--dry-run] [--commit]');
    process.exit(1);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
