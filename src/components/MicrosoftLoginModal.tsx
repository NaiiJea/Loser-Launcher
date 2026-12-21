import { useCallback, useEffect, useRef, useState } from 'react';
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
import type { DeviceCodePrompt } from '../types/launcher';

export function MicrosoftMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 21 21" className={className} aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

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
  const [hasCopied, setHasCopied] = useState(false);
  const [totalDuration, setTotalDuration] = useState<number>(900);
  const [remaining, setRemaining] = useState<number>(900);
  const flowSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const startFlow = useCallback(async () => {
    const seq = ++flowSeqRef.current;
    setLoading(true);
    setLocalError(null);
    setCopiedOpened(false);
    setHasCopied(false);
    onClearError();
    try {
      const res = await api.startMsLogin();
      if (flowSeqRef.current !== seq) return;
      const dur = res.expiresIn || 900;
      setPrompt(res);
      setTotalDuration(dur);
      setRemaining(dur);
    } catch (err) {
      if (flowSeqRef.current !== seq) return;
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      if (flowSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [onClearError]);

  useEffect(() => {
    if (!open) {
      flowSeqRef.current += 1;
      api.cancelMsLogin().catch(() => {});
      setPrompt(null);
      setLocalError(null);
      setCopiedOpened(false);
      setHasCopied(false);
      setLoading(false);
      return undefined;
    }
    startFlow();
    return () => {
      flowSeqRef.current += 1;
      api.cancelMsLogin().catch(() => {});
    };
  }, [open, startFlow]);

  useEffect(() => {
    if (!open || !prompt) return undefined;
    const id = window.setInterval(() => {
      setRemaining((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, prompt]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const activeError = errorMessage || localError;
  const pctRemaining =
    totalDuration > 0 ? Math.max(0, Math.min(100, (remaining / totalDuration) * 100)) : 0;

  const handleClose = () => {
    flowSeqRef.current += 1;
    api.cancelMsLogin().catch(() => {});
    onClose();
  };

  const handleCopyAndOpen = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt.userCode);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
    try {
      await api.openExternalUrl(prompt.verificationUri);
    } catch {
      window.open(prompt.verificationUri, '_blank', 'noopener,noreferrer');
    }
    setCopiedOpened(true);
    setHasCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedOpened(false);
      copyTimerRef.current = null;
    }, 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ms-login-title"
    >
      <div className="bento-popover flex w-full max-w-[448px] flex-col p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <MicrosoftMark className="h-4 w-4 shrink-0" />
            <h2
              id="ms-login-title"
              className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-white"
            >
              MICROSOFT LOGIN
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-[8px] p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Minimal 3-Step Flow Strip */}
        <div className="mt-4 grid grid-cols-3 gap-1.5 text-[9.5px] font-semibold uppercase tracking-wider">
          <div
            className={`flex items-center justify-center gap-1 rounded-[8px] border px-2 py-1.5 ${
              hasCopied
                ? 'border-white/[0.1] bg-white/[0.03] text-zinc-400'
                : 'border-white/30 bg-white/[0.1] text-white'
            }`}
          >
            {hasCopied && <Check className="h-3 w-3 shrink-0 text-[#34d399]" />}
            <span>1. COPY CODE</span>
          </div>
          <div
            className={`flex items-center justify-center gap-1 rounded-[8px] border px-2 py-1.5 ${
              hasCopied
                ? 'border-white/30 bg-white/[0.1] text-white'
                : 'border-white/[0.08] bg-white/[0.02] text-zinc-500'
            }`}
          >
            <span>2. SIGN IN</span>
          </div>
          <div className="flex items-center justify-center gap-1 rounded-[8px] border border-white/[0.08] bg-white/[0.02] px-2 py-1.5 text-zinc-500">
            <span>3. CONNECTED</span>
          </div>
        </div>

        <div className="my-5 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#fbbf24]" />
              <span>REQUESTING CODE</span>
            </div>
          ) : activeError ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-[12px] border border-[#f87171]/35 bg-[#f87171]/10 p-3 text-[12px] text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#f87171] mt-0.5" />
                <span>{activeError}</span>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="bento-btn-ghost px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
                >
                  CLOSE
                </button>
                <button
                  type="button"
                  onClick={startFlow}
                  className="bento-btn-accent inline-flex items-center gap-1.5 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  RETRY
                </button>
              </div>
            </div>
          ) : prompt ? (
            <>
              <div className="bento-inner relative overflow-hidden px-4 py-6 text-center">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-zinc-500 mb-2">
                  DEVICE CODE
                </div>
                <div
                  id="ms-device-code"
                  className="text-[30px] font-bold tracking-[0.24em] text-white select-all tabular-nums"
                >
                  {prompt.userCode}
                </div>
                <div className="mt-2 text-[10.5px] text-zinc-500">
                  {prompt.verificationUri.replace('https://', '')}
                </div>
                {/* Slim 2px Countdown Expiration Bar */}
                <div className="absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.08]">
                  <div
                    className="h-full bg-white/60 transition-[width] duration-1000 linear"
                    style={{ width: `${pctRemaining}%` }}
                  />
                </div>
              </div>

              <button
                id="ms-copy-open-btn"
                type="button"
                onClick={handleCopyAndOpen}
                className="bento-btn-accent flex h-11 w-full items-center justify-center gap-2 px-4 text-[12px] font-bold uppercase tracking-[0.12em] cursor-pointer"
              >
                {copiedOpened ? (
                  <>
                    <Check className="h-4 w-4 text-[#059669]" />
                    COPIED &amp; OPENED
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    COPY CODE &amp; OPEN
                    <ExternalLink className="h-3.5 w-3.5 opacity-75" />
                  </>
                )}
              </button>
            </>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.08] pt-3 text-[10px] font-semibold uppercase tracking-wider tabular-nums">
          <span className="inline-flex items-center gap-2 text-zinc-400">
            {prompt ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-[#fbbf24]" />
                WAITING
              </>
            ) : (
              <span>DEVICE FLOW</span>
            )}
          </span>
          <span className="text-zinc-500">{prompt ? formatCountdown(remaining) : 'MSA'}</span>
        </div>
      </div>
    </div>
  );
}
