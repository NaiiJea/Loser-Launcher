import { useState } from 'react';
import { Minus, Square, X } from 'lucide-react';
import { api } from '../lib/tauri';
import type { UpdateInfo } from '../lib/updater';

interface TitleBarProps {
  update: UpdateInfo | null;
  updating: boolean;
  progress: number;
  installed: boolean;
  onInstall: () => void;
  onRestart: () => void;
}

export function TitleBar({ update, updating, progress, installed, onInstall, onRestart }: TitleBarProps) {
  const [open, setOpen] = useState(false);
  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-end px-1.5 select-none z-30"
    >
      <div className="flex items-center gap-1">
        {updating ? (
          <span className="mr-2 font-mono-code text-[10px] text-zinc-300">Updating v{update?.version} • {progress}%</span>
        ) : installed ? (
          <button type="button" onClick={onRestart} className="mr-2 rounded-full accent-btn px-2.5 py-1 font-mono-code text-[9px] font-bold tracking-wider">RESTART</button>
        ) : update ? (
          <div className="relative mr-2">
            <button type="button" onClick={() => setOpen(!open)} className="rounded-full accent-btn px-2.5 py-1 font-mono-code text-[9px] font-bold tracking-wider">UPDATE v{update.version}</button>
            {open && <div className="glass-popover absolute right-0 top-full z-50 mt-2 w-64 rounded-xl p-3 text-left">
              <div className="font-mono-code text-[10px] font-bold">v{update.version}</div>
              {update.body && <p className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap text-[11px] text-zinc-400">{update.body}</p>}
              <button type="button" onClick={() => { setOpen(false); onInstall(); }} className="accent-btn mt-3 w-full rounded-md py-1.5 font-mono-code text-[10px] font-bold">INSTALL</button>
            </div>}
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => api.minimizeWindow()}
          className="flex h-7 w-9 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
          aria-label="Minimize"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => api.toggleMaximizeWindow()}
          className="flex h-7 w-9 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors"
          aria-label="Maximize"
        >
          <Square className="h-2.5 w-2.5" />
        </button>
        <button
          type="button"
          onClick={() => api.closeWindow()}
          className="flex h-7 w-9 items-center justify-center rounded-md text-zinc-400 hover:bg-[#EF4444]/85 hover:text-white transition-colors"
          aria-label="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
