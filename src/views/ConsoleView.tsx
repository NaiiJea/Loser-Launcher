import { Square } from 'lucide-react';
import { BentoCard } from '../components/BentoCard';
import { ConsolePanel } from '../components/ConsoleDrawer';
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
  return (
    <BentoCard className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.09] px-5 py-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-white">
            CONSOLE
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-[6px] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
              launchState.state === 'Running' || launchState.state === 'Downloading'
                ? 'bento-pill-accent'
                : launchState.state === 'Crashed'
                  ? 'border border-red-500/40 bg-red-500/15 text-red-300'
                  : 'bg-white/[0.06] text-zinc-400'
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
                      : 'border border-zinc-500 bg-transparent'
              }`}
            />
            {launchState.state}
          </span>
        </div>

        {launchState.state === 'Running' && (
          <button
            type="button"
            onClick={onKill}
            className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-red-500/45 bg-red-500/20 px-3 text-[10px] font-bold uppercase tracking-wider text-red-200 hover:bg-red-500/30 cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            STOP
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <ConsolePanel
          logs={logs}
          launchState={launchState}
          selectedInstance={selectedInstance}
          onLaunch={onLaunch}
          onClear={onClear}
        />
      </div>
    </BentoCard>
  );
}
