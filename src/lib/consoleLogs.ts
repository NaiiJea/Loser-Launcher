import type { ConsoleLogEvent } from '../types/launcher';

const REDACTED = '[REDACTED]';

/**
 * Redacts sensitive tokens, Bearer headers, JWTs, and OS user profile paths
 * before console logs are copied to the clipboard or exported to disk.
 */
export function redactConsoleLine(line: string): string {
  let out = line;

  // --accessToken <val> / --accessToken=<val> and --session <val> / --session=<val>
  out = out.replace(
    /(--(?:accessToken|session)(?:=|\s+))(?!\[REDACTED\])([^\s"',]+)/g,
    `$1${REDACTED}`
  );

  // Authorization / Bearer headers (case-insensitive)
  out = out.replace(/\b(Bearer\s+)(?!\[REDACTED\])([^\s"',]+)/gi, `$1${REDACTED}`);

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

  // Sensitive OS user home paths (Windows backslash & forward slash, macOS, Linux)
  out = out.replace(/([A-Za-z]:\\Users\\)(?!\[REDACTED\])([^\\\s"',;:)\]}]+)/gi, `$1${REDACTED}`);
  out = out.replace(/([A-Za-z]:\/Users\/)(?!\[REDACTED\])([^/\s"',;:)\]}]+)/gi, `$1${REDACTED}`);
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
