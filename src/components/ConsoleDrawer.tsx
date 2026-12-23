import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Copy,
  Check,
  Download,
  Search,
  Trash2,
  Play,
  Terminal,
  X,
} from 'lucide-react';
import {
  buildConsoleExportFilename,
  buildDebugInfoMarkdown,
  capConsoleLogs,
  countConsoleLogsByLevel,
  filterConsoleLogs,
  formatConsoleLogsForExport,
  type ConsoleFilterLevel,
} from '../lib/consoleLogs';
import { api } from '../lib/tauri';
import type { ConsoleLogEvent, Instance, LaunchState, LogLevel } from '../types/launcher';

interface ConsolePanelProps {
  logs: ConsoleLogEvent[];
  launchState?: LaunchState;
  selectedInstance?: Instance | null;
  filterLevel?: ConsoleFilterLevel;
  onFilterLevelChange?: (level: ConsoleFilterLevel) => void;
  onLaunch?: (id: string) => void;
  onClear: () => void;
}

interface CrashDiagnostic {
  id: 'java-mismatch' | 'out-of-memory' | 'missing-mod';
  title: string;
  hint: string;
}

const DIAGNOSTIC_RULES: Array<{
  id: CrashDiagnostic['id'];
  title: string;
  hint: string;
  pattern: RegExp;
}> = [
  {
    id: 'java-mismatch',
    title: 'Java Version Mismatch',
    hint: 'This instance may be using an incompatible Java runtime. Check Java settings in Edit Profile.',
    pattern:
      /UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime|Incompatible Java|unsupported class file major version/i,
  },
  {
    id: 'out-of-memory',
    title: 'Out of Memory',
    hint: 'The game ran out of heap space. Try increasing Max RAM in Edit Profile.',
    pattern:
      /java\.lang\.OutOfMemoryError|Java heap space|GC overhead limit exceeded|exit code (?:137|-805306369)/i,
  },
  {
    id: 'missing-mod',
    title: 'Missing Mod or Dependency',
    hint: 'A required mod, library, or loader dependency appears missing or incompatible.',
    pattern:
      /Mod resolution failed|Missing or unsupported mandatory dependencies|Incompatible mod set|java\.lang\.NoClassDefFoundError|java\.lang\.ClassNotFoundException|requires version/i,
  },
];

function detectCrashDiagnostics(logs: ConsoleLogEvent[]): CrashDiagnostic[] {
  const found: CrashDiagnostic[] = [];
  for (const rule of DIAGNOSTIC_RULES) {
    if (logs.some((entry) => rule.pattern.test(entry.line))) {
      found.push({ id: rule.id, title: rule.title, hint: rule.hint });
    }
  }
  return found;
}

const LEVEL_STYLES: Record<LogLevel, string> = {
  INFO: 'text-zinc-300',
  WARN: 'text-[#fbbf24]',
  ERROR: 'text-[#f87171]',
  DEBUG: 'text-zinc-500',
};

const LEVEL_BADGES: Record<LogLevel, string> = {
  INFO: 'bg-white/[0.06] text-zinc-400',
  WARN: 'bg-[#fbbf24]/15 text-[#fbbf24]',
  ERROR: 'bg-[#f87171]/15 text-[#f87171]',
  DEBUG: 'bg-white/[0.04] text-zinc-500',
};

export function ConsolePanel({
  logs,
  launchState,
  selectedInstance,
  filterLevel: controlledFilterLevel,
  onFilterLevelChange,
  onLaunch,
  onClear,
}: ConsolePanelProps) {
  const [internalFilterLevel, setInternalFilterLevel] = useState<ConsoleFilterLevel>('ALL');
  const activeFilterLevel = controlledFilterLevel ?? internalFilterLevel;
  const setFilterLevel = (next: ConsoleFilterLevel) => {
    if (onFilterLevelChange) {
      onFilterLevelChange(next);
    } else {
      setInternalFilterLevel(next);
    }
  };
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [dismissedDiagnostics, setDismissedDiagnostics] = useState<string>('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [debugCopyStatus, setDebugCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [launcherVersion, setLauncherVersion] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'exported' | 'error'>(
    'idle'
  );
  const bottomRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const debugCopyTimerRef = useRef<number | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;
    api
      .getAppVersion()
      .then((v) => {
        if (!cancelled) setLauncherVersion(v);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      isMountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (debugCopyTimerRef.current !== null) {
        window.clearTimeout(debugCopyTimerRef.current);
      }
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const cappedLogs = useMemo(() => capConsoleLogs(logs), [logs]);
  const counts = useMemo(() => countConsoleLogsByLevel(cappedLogs), [cappedLogs]);
  const diagnostics = useMemo(() => detectCrashDiagnostics(cappedLogs), [cappedLogs]);
  const diagnosticKey = diagnostics.map((d) => d.id).join(',');
  const showDiagnostics = diagnostics.length > 0 && dismissedDiagnostics !== diagnosticKey;
  const filtered = useMemo(
    () => filterConsoleLogs(cappedLogs, activeFilterLevel, search),
    [cappedLogs, activeFilterLevel, search]
  );

  useEffect(() => {
    if (autoScroll && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' });
    }
  }, [filtered, autoScroll]);

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok;
      } catch {
        return false;
      }
    }
  };

  const handleCopy = async () => {
    if (filtered.length === 0) return;
    const text = formatConsoleLogsForExport(filtered);
    const ok = await copyToClipboard(text);

    if (!isMountedRef.current) return;
    setCopyStatus(ok ? 'copied' : 'error');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleCopyDebugInfo = async () => {
    const snippet = buildDebugInfoMarkdown({
      launcherVersion,
      instance: selectedInstance ?? null,
      logs: cappedLogs,
    });
    const ok = await copyToClipboard(snippet);

    if (!isMountedRef.current) return;
    setDebugCopyStatus(ok ? 'copied' : 'error');
    if (debugCopyTimerRef.current !== null) {
      window.clearTimeout(debugCopyTimerRef.current);
    }
    debugCopyTimerRef.current = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      setDebugCopyStatus('idle');
      debugCopyTimerRef.current = null;
    }, 1800);
  };

  const handleExport = async () => {
    if (filtered.length === 0 || exportStatus === 'exporting') return;
    setExportStatus('exporting');
    const text = formatConsoleLogsForExport(filtered);
    const defaultName = buildConsoleExportFilename(selectedInstance?.name);
    try {
      const result = await api.exportConsoleLogs(text, defaultName);
      if (!isMountedRef.current) return;
      if (result === null) {
        setExportStatus('idle');
        return;
      }
      setExportStatus('exported');
    } catch {
      if (!isMountedRef.current) return;
      setExportStatus('error');
    }

    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      setExportStatus('idle');
      exportTimerRef.current = null;
    }, 2000);
  };

  const canQuickLaunch =
    Boolean(selectedInstance) &&
    Boolean(onLaunch) &&
    (!launchState || launchState.state === 'Idle' || launchState.state === 'Crashed');

  return (
    <div className="flex h-full flex-col bg-black/40">
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-0.5 rounded-[10px] bg-white/[0.04] p-0.5">
          {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilterLevel(lvl)}
              className={`inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1 text-[10.5px] font-medium transition-colors cursor-pointer ${
                activeFilterLevel === lvl
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span>
                {lvl === 'ALL' ? 'All' : lvl === 'INFO' ? 'Info' : lvl === 'WARN' ? 'Warn' : 'Error'}
              </span>
              {counts[lvl] > 0 && (
                <span className="tabular-nums text-[9.5px] opacity-65">{counts[lvl]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[140px] max-w-[260px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter logs"
            className={`h-7 w-full rounded-[9px] bg-white/[0.04] pl-8 text-[11.5px] text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.07] focus:outline-none transition-colors ${
              search ? 'pr-7' : 'pr-2.5'
            }`}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`rounded-[8px] px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              autoScroll
                ? 'bg-white/[0.12] text-white'
                : 'bg-white/[0.03] text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
            }`}
          >
            Auto-scroll
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={filtered.length === 0}
            title="Copy filtered logs to clipboard (sensitive data redacted)"
            className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
              filtered.length === 0
                ? 'bg-white/[0.02] text-zinc-600 cursor-not-allowed'
                : copyStatus === 'copied'
                  ? 'bg-emerald-500/15 text-emerald-300 cursor-pointer'
                  : copyStatus === 'error'
                    ? 'bg-red-500/15 text-red-300 cursor-pointer'
                    : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white cursor-pointer'
            }`}
          >
            {copyStatus === 'copied' ? (
              <Check className="h-3 w-3" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copyStatus === 'copied'
              ? 'Copied'
              : copyStatus === 'error'
                ? 'Copy failed'
                : 'Copy Log'}
          </button>
          <button
            type="button"
            onClick={handleCopyDebugInfo}
            title="Copy redacted debug info snippet as Markdown"
            className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              debugCopyStatus === 'copied'
                ? 'bg-emerald-500/15 text-emerald-300'
                : debugCopyStatus === 'error'
                  ? 'bg-red-500/15 text-red-300'
                  : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
            }`}
          >
            {debugCopyStatus === 'copied' ? (
              <Check className="h-3 w-3" />
            ) : (
              <Bug className="h-3 w-3" />
            )}
            {debugCopyStatus === 'copied'
              ? 'Copied'
              : debugCopyStatus === 'error'
                ? 'Copy failed'
                : 'Copy Debug'}
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={filtered.length === 0 || exportStatus === 'exporting'}
            title="Export filtered logs as .log/.txt (sensitive data redacted)"
            className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
              filtered.length === 0
                ? 'bg-white/[0.02] text-zinc-600 cursor-not-allowed'
                : exportStatus === 'exported'
                  ? 'bg-emerald-500/15 text-emerald-300 cursor-pointer'
                  : exportStatus === 'error'
                    ? 'bg-red-500/15 text-red-300 cursor-pointer'
                    : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white cursor-pointer'
            }`}
          >
            {exportStatus === 'exported' ? (
              <Check className="h-3 w-3" />
            ) : (
              <Download className="h-3 w-3" />
            )}
            {exportStatus === 'exporting'
              ? 'Exporting…'
              : exportStatus === 'exported'
                ? 'Exported'
                : exportStatus === 'error'
                  ? 'Export failed'
                  : 'Export Log'}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-[8px] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-400 hover:bg-red-500/15 hover:text-[#f87171] transition-colors cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        </div>
      </div>

      {showDiagnostics && (
        <div
          role="status"
          className="flex shrink-0 items-start justify-between gap-3 border-b border-amber-500/25 bg-amber-500/[0.08] px-4 py-2 text-[11.5px]"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#fbbf24]" />
            <div className="min-w-0 space-y-0.5">
              {diagnostics.map((diag) => (
                <div key={diag.id} className="leading-snug">
                  <span className="font-semibold text-amber-200">{diag.title}:</span>{' '}
                  <span className="text-zinc-300">{diag.hint}</span>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedDiagnostics(diagnosticKey)}
            aria-label="Dismiss diagnostic hints"
            className="shrink-0 rounded-[6px] p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[11.5px] leading-[1.65] tabular-nums">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/[0.04] text-zinc-400">
              <Terminal className="h-4 w-4" strokeWidth={1.6} />
            </div>
            {cappedLogs.length > 0 ? (
              <>
                <span className="text-[12.5px] font-medium text-zinc-500">
                  No matching logs
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFilterLevel('ALL');
                    setSearch('');
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-white/[0.08] px-3.5 text-[11.5px] font-medium text-zinc-200 hover:bg-white/[0.14] hover:text-white transition-colors cursor-pointer"
                >
                  Reset filters
                </button>
              </>
            ) : (
              <>
                <span className="text-[12.5px] font-medium text-zinc-500">
                  {launchState ? `${launchState.state} — no output` : 'No output'}
                </span>
                {canQuickLaunch && selectedInstance && onLaunch && (
                  <button
                    type="button"
                    onClick={() => onLaunch(selectedInstance.id)}
                    className="bento-btn-accent inline-flex h-8 items-center gap-1.5 rounded-[9px] px-4 text-[11.5px] font-bold cursor-pointer"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Launch {selectedInstance.name}
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          filtered.map((entry, idx) => (
            <div
              key={`${entry.timestamp}-${idx}`}
              className="flex items-start gap-2.5 rounded-[6px] px-1.5 py-0.5 hover:bg-white/[0.03]"
            >
              <span className="shrink-0 text-zinc-600 select-none tabular-nums">
                {entry.timestamp}
              </span>
              <span
                className={`shrink-0 rounded-[5px] px-1.5 text-[9.5px] font-semibold leading-[1.55] mt-[1px] select-none ${LEVEL_BADGES[entry.level]}`}
              >
                {entry.level}
              </span>
              <span className={`break-all whitespace-pre-wrap ${LEVEL_STYLES[entry.level]}`}>
                {entry.line}
              </span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
