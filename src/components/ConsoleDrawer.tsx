import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, Search, Trash2 } from 'lucide-react';
import type { ConsoleLogEvent, LogLevel } from '../types/launcher';

interface ConsolePanelProps {
  logs: ConsoleLogEvent[];
  onClear: () => void;
}

const LEVEL_STYLES: Record<LogLevel, string> = {
  INFO: 'text-zinc-300',
  WARN: 'text-[#F59E0B]',
  ERROR: 'text-[#EF4444]',
  DEBUG: 'text-zinc-500',
};

const LEVEL_BADGES: Record<LogLevel, string> = {
  INFO: 'bg-white/[0.06] text-zinc-400',
  WARN: 'bg-[#F59E0B]/15 text-[#F59E0B]',
  ERROR: 'bg-[#EF4444]/15 text-[#EF4444]',
  DEBUG: 'bg-white/[0.04] text-zinc-500',
};

export function ConsolePanel({ logs, onClear }: ConsolePanelProps) {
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

  return (
    <div className="flex h-full flex-col bg-[#08080A]/60">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-4 py-2.5">
        <div className="flex items-center gap-0.5 rounded-lg bg-black/40 p-0.5 border border-white/[0.07]">
          {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilterLevel(lvl)}
              className={`rounded-md px-2 py-1 font-mono-code text-[10px] font-semibold tracking-wider transition-colors cursor-pointer ${
                filterLevel === lvl
                  ? 'bg-white/[0.1] text-[var(--ll-accent)]'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[140px] max-w-[260px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="FILTER"
            className="glass-input h-7 w-full rounded-md pl-8 pr-2 font-mono-code text-[10.5px] tracking-wider"
          />
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`rounded-md border px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
              autoScroll
                ? 'border-[var(--ll-accent)]/45 accent-tint-soft'
                : 'border-white/[0.08] text-zinc-500 hover:text-zinc-200'
            }`}
          >
            SCROLL
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--ll-accent)]" /> : <Copy className="h-3 w-3" />}
            {copied ? 'COPIED' : 'COPY LOG'}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] px-2.5 py-1 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-400 hover:border-[#EF4444]/40 hover:text-[#EF4444] transition-colors cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            CLEAR
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 font-mono-code text-[11.5px] leading-[1.65]">
        {filtered.length === 0 ? (
          <div className="flex h-full items-center justify-center font-mono-code text-[11px] uppercase tracking-[0.16em] text-zinc-600">
            NO OUTPUT
          </div>
        ) : (
          filtered.map((entry, idx) => (
            <div
              key={`${entry.timestamp}-${idx}`}
              className="flex items-start gap-2.5 rounded px-1.5 py-0.5 hover:bg-white/[0.03]"
            >
              <span className="shrink-0 text-zinc-600 select-none">{entry.timestamp}</span>
              <span
                className={`shrink-0 rounded px-1.5 text-[9.5px] font-semibold leading-[1.55] mt-[1px] select-none ${LEVEL_BADGES[entry.level]}`}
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
