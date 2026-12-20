import { useState } from 'react';
import { LoserLogo } from './LoserLogo';
import type { ColorTheme, LauncherSettings, UiStyle } from '../types/launcher';

const THEMES: ColorTheme[] = ['mono', 'ice', 'emerald', 'crimson', 'amber'];

interface SetupScreenProps {
  settings: LauncherSettings;
  onComplete: (settings: LauncherSettings) => Promise<void>;
}

export function SetupScreen({ settings, onComplete }: SetupScreenProps) {
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    setSaving(true);
    try {
      await onComplete({ ...draft, setupComplete: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#060607] p-6 text-zinc-100">
      <div className="w-full max-w-[500px]">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05]">
            <LoserLogo className="h-5 w-5" />
          </div>
          <div>
            <div className="font-display text-sm font-bold uppercase tracking-[0.16em]">Loser Launcher</div>
            <div className="mt-1 text-xs text-zinc-500">INITIAL SETUP</div>
          </div>
        </div>

        <h1 className="font-display text-2xl font-bold">SETTINGS</h1>

        <section className="mt-7">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400">COLOR</h2>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((theme) => (
              <button
                key={theme}
                type="button"
                onClick={() => setDraft((current) => ({ ...current, colorTheme: theme }))}
                className={`rounded-md border px-3 py-2 text-xs font-semibold uppercase tracking-wide ${
                  draft.colorTheme === theme
                    ? 'border-[var(--ll-accent)] text-white'
                    : 'border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {theme}
              </button>
            ))}
          </div>
        </section>

        <section className="mt-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400">INTERFACE</h2>
          <div className="flex gap-2">
            {(['modern', 'pixel'] as UiStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => setDraft((current) => ({ ...current, uiStyle: style }))}
                className={`rounded-md border px-3 py-2 text-xs font-semibold uppercase tracking-wide ${
                  draft.uiStyle === style
                    ? 'border-[var(--ll-accent)] text-white'
                    : 'border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {style}
              </button>
            ))}
          </div>
        </section>

        <label className="mt-6 flex cursor-pointer items-center justify-between border-t border-white/[0.08] py-4">
          <span>
            <span className="block text-sm font-semibold">Discord Rich Presence</span>
            <span className="mt-1 block text-xs text-zinc-500">Show launcher and game activity in Discord.</span>
          </span>
          <input
            type="checkbox"
            checked={draft.discordRpcEnabled}
            onChange={(event) =>
              setDraft((current) => ({ ...current, discordRpcEnabled: event.target.checked }))
            }
            className="h-4 w-4 accent-[var(--ll-accent)]"
          />
        </label>

        <button
          type="button"
          disabled={saving}
          onClick={() => void finish()}
          className="accent-btn mt-5 h-11 w-full rounded-lg font-display text-xs font-bold uppercase tracking-[0.14em] disabled:opacity-50"
        >
          {saving ? 'SAVING' : 'CONTINUE'}
        </button>
      </div>
    </div>
  );
}
