import { Minus, Square, X } from 'lucide-react';
import { api } from '../lib/tauri';

export function TitleBar() {
  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-end px-1.5 select-none z-30"
    >
      <div className="flex items-center">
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
