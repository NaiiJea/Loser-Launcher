import { useMemo, useState } from 'react';
import { Square } from 'lucide-react';
import { BentoCard } from '../components/BentoCard';
import { ConsolePanel } from '../components/ConsoleDrawer';
import {
  capConsoleLogs,
  countConsoleLogsByLevel,
  MAX_CONSOLE_BUFFER_LINES,
  type ConsoleFilterLevel,
} from '../lib/consoleLogs';
import type { ConsoleLogEvent, Instance, LaunchState } from '../types/launcher';

interface ConsoleViewProps {
  logs: ConsoleLogEvent[];
  launchState: LaunchState;
  selectedInstance: Instance | null;
  onLaunch: (id: string) => void;
  onClear: () => void;
  onKill: () => void;
}

export function ConsoleView({
  logs,
  launchState,
  selectedInstance,
  onLaunch,
  onClear,
  onKill,
}: ConsoleViewProps) {
  const [filterLevel, setFilterLevel] = useState<ConsoleFilterLevel>('ALL');
  const cappedLogs = useMemo(() => capConsoleLogs(logs), [logs]);
  const counts = useMemo(() => countConsoleLogsByLevel(cappedLogs), [cappedLogs]);

  return (
    <BentoCard className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[16px] font-bold tracking-tight text-white">Console</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              launchState.state === 'Running' || launchState.state === 'Downloading'
                ? 'bg-white/[0.1] text-white'
                : launchState.state === 'Crashed'
                  ? 'bg-red-500/15 text-red-300'
                  : 'bg-white/[0.05] text-zinc-400'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                launchState.state === 'Running'
                  ? 'bg-[#34d399] animate-pulse'
                  : launchState.state === 'Downloading'
                    ? 'bg-[#fbbf24] animate-pulse'
                    : launchState.state === 'Crashed'
                      ? 'bg-[#f87171]'
                      : 'bg-zinc-500'
              }`}
            />
            {launchState.state}
          </span>
          <span className="rounded-full bg-white/[0.04] px-2.5 py-0.5 text-[10.5px] font-medium tabular-nums text-zinc-500">
            {cappedLogs.length.toLocaleString()} / {MAX_CONSOLE_BUFFER_LINES.toLocaleString()}
          </span>
          {counts.WARN > 0 && (
            <button
              type="button"
              onClick={() => setFilterLevel((prev) => (prev === 'WARN' ? 'ALL' : 'WARN'))}
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                filterLevel === 'WARN'
                  ? 'bg-[#fbbf24]/25 text-[#fbbf24]'
                  : 'bg-[#fbbf24]/10 text-[#fbbf24]/85 hover:bg-[#fbbf24]/20'
              }`}
            >
              {counts.WARN} Warn
            </button>
          )}
          {counts.ERROR > 0 && (
            <button
              type="button"
              onClick={() => setFilterLevel((prev) => (prev === 'ERROR' ? 'ALL' : 'ERROR'))}
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                filterLevel === 'ERROR'
                  ? 'bg-[#f87171]/25 text-[#f87171]'
                  : 'bg-[#f87171]/10 text-[#f87171]/85 hover:bg-[#f87171]/20'
              }`}
            >
              {counts.ERROR} Error
            </button>
          )}
        </div>

        {launchState.state === 'Running' && (
          <button
            type="button"
            onClick={onKill}
            className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-red-500/40 bg-red-500/15 px-3 text-[11px] font-semibold text-red-200 hover:bg-red-500/25 transition-colors cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <ConsolePanel
          logs={cappedLogs}
          launchState={launchState}
          selectedInstance={selectedInstance}
          filterLevel={filterLevel}
          onFilterLevelChange={setFilterLevel}
          onLaunch={onLaunch}
          onClear={onClear}
        />
      </div>
    </BentoCard>
  );
}
