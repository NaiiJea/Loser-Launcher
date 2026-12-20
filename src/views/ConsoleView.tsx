import { Square } from 'lucide-react';
import { ConsolePanel } from '../components/ConsoleDrawer';
import type { ConsoleLogEvent, LaunchState } from '../types/launcher';

interface ConsoleViewProps {
  logs: ConsoleLogEvent[];
  launchState: LaunchState;
  onClear: () => void;
  onKill: () => void;
}

export function ConsoleView({ logs, launchState, onClear, onKill }: ConsoleViewProps) {
  return (
    <div className="flex h-full w-full px-0 py-4 lg:py-5">
      <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-[15px] font-bold uppercase tracking-[0.16em] text-white">
              CONSOLE
            </h1>
            <span
              className={`rounded px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider ${
                launchState.state === 'Running'
                  ? 'bg-[#10B981]/15 text-[#10B981]'
                  : launchState.state === 'Downloading'
                    ? 'accent-tint-soft'
                    : launchState.state === 'Crashed'
                      ? 'bg-[#EF4444]/15 text-[#EF4444]'
                      : 'bg-white/[0.06] text-zinc-400'
              }`}
            >
              {launchState.state}
            </span>
          </div>

          {launchState.state === 'Running' && (
            <button
              type="button"
              onClick={onKill}
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#EF4444] px-3 font-mono-code text-[10px] font-bold uppercase tracking-wider text-white hover:bg-red-600 cursor-pointer"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              STOP
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0">
          <ConsolePanel logs={logs} onClear={onClear} />
        </div>
      </div>
    </div>
  );
}
