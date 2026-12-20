import { useCallback, useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { LoserLogo } from './LoserLogo';
import type { DeviceCodePrompt } from '../types/launcher';

interface MicrosoftLoginModalProps {
  open: boolean;
  errorMessage: string | null;
  onClearError: () => void;
  onClose: () => void;
}

function formatCountdown(secs: number): string {
  const s = Math.max(0, secs);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function MicrosoftLoginModal({
  open,
  errorMessage,
  onClearError,
  onClose,
}: MicrosoftLoginModalProps) {
  const [prompt, setPrompt] = useState<DeviceCodePrompt | null>(null);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedOpened, setCopiedOpened] = useState(false);
  const [remaining, setRemaining] = useState<number>(900);

  const startFlow = useCallback(async () => {
    setLoading(true);
    setLocalError(null);
    setCopiedOpened(false);
    onClearError();
    try {
      const res = await api.startMsLogin();
      setPrompt(res);
      setRemaining(res.expiresIn || 900);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onClearError]);

  useEffect(() => {
    if (!open) {
      setPrompt(null);
      setLocalError(null);
      setCopiedOpened(false);
      return;
    }
    startFlow();
  }, [open, startFlow]);

  useEffect(() => {
    if (!open || !prompt) return;
    const id = window.setInterval(() => {
      setRemaining((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, prompt]);

  if (!open) return null;

  const activeError = errorMessage || localError;

  const handleCopyAndOpen = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt.userCode);
    } catch {
      // Clipboard may be blocked in sandboxed preview
    }
    try {
      await api.openExternalUrl(prompt.verificationUri);
    } catch {
      window.open(prompt.verificationUri, '_blank', 'noopener,noreferrer');
    }
    setCopiedOpened(true);
    window.setTimeout(() => setCopiedOpened(false), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ms-login-title"
    >
      <div className="glass-popover grid w-full max-w-[660px] grid-cols-1 sm:grid-cols-12 rounded-2xl overflow-hidden">
        {/* Left Pane: Noctra matte-obsidian auth column */}
        <div className="sm:col-span-7 flex flex-col justify-between bg-[#09090D] p-6">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] border border-white/[0.1]">
                <LoserLogo className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-[13.5px] font-extrabold uppercase tracking-[0.16em] text-white leading-tight">
                  LOSER LAUNCHER
                </div>
                <h2
                  id="ms-login-title"
                  className="mt-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500"
                >
                  MICROSOFT LOGIN
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="my-6 space-y-4">
            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-10 font-mono-code text-[11px] uppercase tracking-[0.12em] text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--ll-accent)]" />
                <span>REQUESTING CODE</span>
              </div>
            ) : activeError ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 p-3 text-[12px] text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444] mt-0.5" />
                  <span>{activeError}</span>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-white/[0.1] px-3.5 py-2 font-mono-code text-[11px] font-semibold uppercase tracking-wider text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
                  >
                    CLOSE
                  </button>
                  <button
                    type="button"
                    onClick={startFlow}
                    className="inline-flex items-center gap-1.5 rounded-lg accent-btn px-3.5 py-2 font-mono-code text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    RETRY
                  </button>
                </div>
              </div>
            ) : prompt ? (
              <>
                <div className="rounded-xl border border-white/[0.09] bg-black/55 px-4 py-5 text-center">
                  <div className="font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.2em] text-zinc-500 mb-2">
                    DEVICE CODE
                  </div>
                  <div
                    id="ms-device-code"
                    className="font-mono-code text-[28px] font-semibold tracking-[0.24em] text-[var(--ll-accent)] select-all"
                  >
                    {prompt.userCode}
                  </div>
                  <div className="mt-2 font-mono-code text-[10.5px] text-zinc-500">
                    {prompt.verificationUri.replace('https://', '')}
                  </div>
                </div>

                {/* Noctra high-contrast white Microsoft CTA */}
                <button
                  id="ms-copy-open-btn"
                  type="button"
                  onClick={handleCopyAndOpen}
                  className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-white px-4 font-display text-[12px] font-bold uppercase tracking-[0.1em] text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  {copiedOpened ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      COPIED & OPENED
                    </>
                  ) : (
                    <>
                      <svg viewBox="0 0 21 21" className="h-4 w-4 shrink-0" aria-hidden="true">
                        <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                        <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                        <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                        <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                      </svg>
                      COPY CODE & OPEN
                      <ExternalLink className="h-3.5 w-3.5 opacity-60" />
                    </>
                  )}
                </button>
              </>
            ) : null}
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.07] pt-3 font-mono-code text-[10px] uppercase tracking-wider">
            <span className="inline-flex items-center gap-2 text-zinc-400">
              {prompt ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--ll-accent)]" />
                  WAITING
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-zinc-500">
                  <Copy className="h-3 w-3" />
                  DEVICE FLOW
                </span>
              )}
            </span>
            <span className="text-zinc-500">{prompt ? formatCountdown(remaining) : 'MSA'}</span>
          </div>
        </div>

        {/* Right Pane: Offline Noctra volumetric obsidian-voxel & lantern art */}
        <div
          className="noctra-modal-art hidden sm:flex sm:col-span-5 relative flex-col items-center justify-center overflow-hidden border-l border-white/[0.08]"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 280 380"
            className="absolute inset-0 h-full w-full object-cover"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <radialGradient id="noctra-glow-top" cx="72%" cy="28%" r="42%">
                <stop offset="0%" stopColor="var(--ll-accent)" stopOpacity="0.55" />
                <stop offset="100%" stopColor="var(--ll-accent)" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="noctra-glow-left" cx="24%" cy="68%" r="36%">
                <stop offset="0%" stopColor="var(--ll-accent)" stopOpacity="0.4" />
                <stop offset="100%" stopColor="var(--ll-accent)" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Ambient glow washes */}
            <rect width="280" height="380" fill="url(#noctra-glow-top)" />
            <rect width="280" height="380" fill="url(#noctra-glow-left)" />

            {/* Hanging lantern chain (top right) */}
            <g stroke="#2a2d38" strokeWidth="2" opacity="0.85">
              <line x1="202" y1="0" x2="202" y2="86" strokeDasharray="5 4" />
            </g>
            {/* Glowing Lantern */}
            <rect x="190" y="88" width="24" height="28" rx="2" fill="#0d0e14" stroke="#2c303c" strokeWidth="2" />
            <rect x="194" y="93" width="16" height="18" fill="var(--ll-accent)" opacity="0.92" />
            <rect x="196" y="84" width="12" height="4" fill="#1e202b" />

            {/* Secondary distant lantern (left) */}
            <line x1="68" y1="0" x2="68" y2="215" stroke="#222530" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.7" />
            <rect x="59" y="216" width="18" height="22" rx="1.5" fill="#0b0c11" stroke="#262a36" strokeWidth="1.5" />
            <rect x="62" y="220" width="12" height="14" fill="var(--ll-accent)" opacity="0.78" />

            {/* Isometric obsidian stepping blocks */}
            <g>
              {/* Back block */}
              <polygon points="140,218 202,248 140,278 78,248" fill="#171923" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
              <polygon points="78,248 140,278 140,342 78,312" fill="#0d0f16" />
              <polygon points="140,278 202,248 202,312 140,342" fill="#08090e" />

              {/* Center illuminated pedestal top */}
              <polygon points="140,232 174,248 140,265 106,248" fill="var(--ll-accent)" opacity="0.24" />
              <polygon points="140,239 158,248 140,257 122,248" fill="var(--ll-accent)" opacity="0.88" />

              {/* Left foreground block */}
              <polygon points="56,282 108,308 56,334 4,308" fill="#13151d" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              <polygon points="4,308 56,334 56,390 4,364" fill="#090a0f" />
              <polygon points="56,334 108,308 108,364 56,390" fill="#06070a" />

              {/* Right foreground block */}
              <polygon points="224,290 278,316 224,342 170,316" fill="#151720" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              <polygon points="170,316 224,342 224,394 170,368" fill="#0a0b10" />
              <polygon points="224,342 278,316 278,368 224,394" fill="#07080b" />
            </g>

            {/* Subtle floating ember pixels */}
            <g fill="var(--ll-accent)">
              <rect x="122" y="176" width="4" height="4" opacity="0.7" />
              <rect x="164" y="148" width="3" height="3" opacity="0.55" />
              <rect x="94" y="196" width="3" height="3" opacity="0.4" />
              <rect x="228" y="162" width="4" height="4" opacity="0.6" />
              <rect x="148" y="208" width="2.5" height="2.5" opacity="0.8" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
