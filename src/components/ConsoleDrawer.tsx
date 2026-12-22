import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, Search, Trash2, Play, Terminal } from 'lucide-react';
import type { ConsoleLogEvent, Instance, LaunchState, LogLevel } from '../types/launcher';

interface ConsolePanelProps {
  logs: ConsoleLogEvent[];
  launchState?: LaunchState;
  selectedInstance?: Instance | null;
  onLaunch?: (id: string) => void;
  onClear: () => void;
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
  onLaunch,
  onClear,
}: ConsolePanelProps) {
  const [filterLevel, setFilterLevel] = useState<'ALL' | LogLevel>('ALL');
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (filterLevel !== 'ALL' && entry.level !== filterLevel) return false;
      if (q && !entry.line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, filterLevel, search]);

  useEffect(() => {
    if (autoScroll && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' });
    }
  }, [filtered.length, autoScroll]);

  const handleCopy = async () => {
    const text = filtered.map((l) => `[${l.timestamp}] [${l.level}] ${l.line}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      // Ignore clipboard failures
    }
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
              className={`rounded-[8px] px-2.5 py-1 text-[10.5px] font-medium transition-colors cursor-pointer ${
                filterLevel === lvl
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {lvl === 'ALL' ? 'All' : lvl === 'INFO' ? 'Info' : lvl === 'WARN' ? 'Warn' : 'Error'}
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
            className="h-7 w-full rounded-[9px] bg-white/[0.04] pl-8 pr-2.5 text-[11.5px] text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.07] focus:outline-none transition-colors"
          />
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
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.09] hover:text-white transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-white" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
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

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[11.5px] leading-[1.65] tabular-nums">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/[0.04] text-zinc-400">
              <Terminal className="h-4 w-4" strokeWidth={1.6} />
            </div>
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
