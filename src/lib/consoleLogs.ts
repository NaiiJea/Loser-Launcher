import type { ConsoleLogEvent, Instance, LogLevel } from '../types/launcher';

const REDACTED = '[REDACTED]';

export const MAX_CONSOLE_BUFFER_LINES = 2000;
export type ConsoleFilterLevel = 'ALL' | LogLevel;

export function capConsoleLogs(
  logs: ConsoleLogEvent[],
  maxLines = MAX_CONSOLE_BUFFER_LINES
): ConsoleLogEvent[] {
  return logs.length > maxLines ? logs.slice(logs.length - maxLines) : logs;
}

export function filterConsoleLogs(
  logs: ConsoleLogEvent[],
  level: ConsoleFilterLevel,
  search: string
): ConsoleLogEvent[] {
  const capped = capConsoleLogs(logs);
  const q = search.trim().toLowerCase();
  return capped.filter((entry) => {
    if (level !== 'ALL' && entry.level !== level) return false;
    if (q && !entry.line.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function countConsoleLogsByLevel(
  logs: ConsoleLogEvent[]
): Record<ConsoleFilterLevel, number> {
  const capped = capConsoleLogs(logs);
  const counts: Record<ConsoleFilterLevel, number> = {
    ALL: capped.length,
    INFO: 0,
    WARN: 0,
    ERROR: 0,
    DEBUG: 0,
  };
  for (const entry of capped) {
    counts[entry.level] += 1;
  }
  return counts;
}

/**
 * Redacts sensitive tokens, Bearer headers, JWTs, and OS user profile paths
 * before console logs are copied to the clipboard or exported to disk.
 */
export function redactConsoleLine(line: string): string {
  let out = line;

  // --accessToken / --session / --quickPlayMultiplayer / --server flags
  out = out.replace(
    /(--(?:accessToken|session|quickPlayMultiplayer|server)(?:=|\s+)["']?)(?!\[REDACTED\])([^\s"',;}\])]+)/g,
    `$1${REDACTED}`
  );

  // Minecraft connection logs: Connecting to <host>, <port> / <host>:<port>
  out = out.replace(
    /(\bConnecting to\s+)(?!\[REDACTED\])(\[[0-9a-fA-F:]+](?::\d{1,5})?|[^\s,;"'()[\]{}]+)/gi,
    `$1${REDACTED}`
  );

  // Bracketed IPv6:port and IPv4:port endpoints (does not match bare version strings like 1.21.4)
  out = out.replace(/\[[0-9a-fA-F:]*:[0-9a-fA-F:]+\]:\d{1,5}\b/g, REDACTED);
  out = out.replace(
    /(?<![A-Za-z0-9.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d):\d{1,5}\b/g,
    REDACTED
  );

  // Authorization / Bearer headers (case-insensitive)
  out = out.replace(/\b(Bearer\s+["']?)(?!\[REDACTED\])([^\s"',;}\])]+)/gi, `$1${REDACTED}`);

  // Key-value and JSON token fields
  out = out.replace(
    /\b((?:access_?token|refresh_?token|id_token|x-access-token)["']?\s*[:=]\s*["']?)(?!\[REDACTED\])([^\s"',;&}\])]+)/gi,
    `$1${REDACTED}`
  );

  // Legacy Minecraft session token: token:<accessToken>:<uuid>
  out = out.replace(/\b(token:)(?!\[REDACTED\])([^\s:"',;&}\]]+)/gi, `$1${REDACTED}`);

  // JWT-shaped tokens (eyJ...)
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g,
    REDACTED
  );

  // Sensitive OS user home paths (Windows backslash & forward slash, including spaces in usernames)
  out = out.replace(
    /([A-Za-z]:\\Users\\)(?!\[REDACTED\])([^\\/:*?"'<>|,;)\]}\r\n\t\s](?:[^\\/:*?"'<>|,;)\]}\r\n\t]*[^\\/:*?"'<>|,;)\]}\r\n\t\s])?)(?=\\)/gi,
    `$1${REDACTED}`
  );
  out = out.replace(
    /((["'])[A-Za-z]:\\Users\\)(?!\[REDACTED\])([^\\/:*?"'<>|,;)\]}\r\n\t\s](?:[^\\/:*?"'<>|,;)\]}\r\n\t]*[^\\/:*?"'<>|,;)\]}\r\n\t\s])?)(?=\2)/gi,
    `$1${REDACTED}`
  );
  out = out.replace(/([A-Za-z]:\\Users\\)(?!\[REDACTED\])([^\\\s"',;:)\]}]+)/gi, `$1${REDACTED}`);

  out = out.replace(
    /([A-Za-z]:\/Users\/)(?!\[REDACTED\])([^\\/:*?"'<>|,;)\]}\r\n\t\s](?:[^\\/:*?"'<>|,;)\]}\r\n\t]*[^\\/:*?"'<>|,;)\]}\r\n\t\s])?)(?=\/)/gi,
    `$1${REDACTED}`
  );
  out = out.replace(
    /((["'])[A-Za-z]:\/Users\/)(?!\[REDACTED\])([^\\/:*?"'<>|,;)\]}\r\n\t\s](?:[^\\/:*?"'<>|,;)\]}\r\n\t]*[^\\/:*?"'<>|,;)\]}\r\n\t\s])?)(?=\2)/gi,
    `$1${REDACTED}`
  );
  out = out.replace(/([A-Za-z]:\/Users\/)(?!\[REDACTED\])([^/\s"',;:)\]}]+)/gi, `$1${REDACTED}`);

  // macOS and Linux home directories
  out = out.replace(/(\/Users\/)(?!\[REDACTED\])([^/\s"',;:)\]}]+)/g, `$1${REDACTED}`);
  out = out.replace(/(\/home\/)(?!\[REDACTED\])([^/\s"',;:)\]}]+)/g, `$1${REDACTED}`);

  return out;
}

export function redactConsoleText(text: string): string {
  return text.split('\n').map(redactConsoleLine).join('\n');
}

export function formatConsoleLogsForExport(logs: ConsoleLogEvent[]): string {
  return logs
    .map((entry) => `[${entry.timestamp}] [${entry.level}] ${redactConsoleLine(entry.line)}`)
    .join('\n');
}

export function detectClientOs(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const raw = `${navigator.userAgent ?? ''} ${navigator.platform ?? ''}`.toLowerCase();
  if (raw.includes('win')) return 'Windows';
  if (raw.includes('mac') || raw.includes('darwin')) return 'macOS';
  if (raw.includes('linux')) return 'Linux';
  return 'Unknown';
}

export function extractJavaFromLogs(logs: ConsoleLogEvent[]): string | null {
  const re = /\[Loser Launcher\] Using (Java \d+ \([^)]+\))/;
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const match = logs[i].line.match(re);
    if (match?.[1]) return match[1];
  }
  return null;
}

export interface DebugInfoOptions {
  launcherVersion: string | null;
  os?: string;
  instance: Instance | null;
  javaVersion?: string | null;
  logs: ConsoleLogEvent[];
  maxLines?: number;
}

export function buildDebugInfoMarkdown({
  launcherVersion,
  os,
  instance,
  javaVersion,
  logs,
  maxLines = 40,
}: DebugInfoOptions): string {
  const launcherLine = launcherVersion?.trim() ? `v${launcherVersion.trim()}` : 'Unknown';
  const osLine = os?.trim() || detectClientOs();
  const mcLine = instance
    ? `${instance.mcVersion} (${instance.loader}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ''})`
    : 'None selected';
  const javaLine = javaVersion?.trim() || extractJavaFromLogs(logs) || 'Unknown';
  const tail = logs.slice(-maxLines);
  const logBlock = tail.length > 0 ? formatConsoleLogsForExport(tail) : '(no console output)';

  const raw = [
    '### Loser Launcher Debug Info',
    `- **Launcher:** ${launcherLine}`,
    `- **OS:** ${osLine}`,
    `- **Minecraft:** ${mcLine}`,
    `- **Java:** ${javaLine}`,
    '',
    '```log',
    logBlock,
    '```',
  ].join('\n');

  return redactConsoleText(raw);
}

export function buildConsoleExportFilename(instanceName?: string | null): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');

  const slug = instanceName
    ? instanceName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    : '';

  return slug ? `loser-launcher-${slug}-${stamp}.log` : `loser-launcher-${stamp}.log`;
}
