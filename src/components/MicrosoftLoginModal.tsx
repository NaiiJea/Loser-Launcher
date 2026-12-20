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
  const copyTimerRef = useRef<number | null>(null);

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
      api.cancelMsLogin().catch(() => {});
      return undefined;
    }
    startFlow();
    return () => {
      api.cancelMsLogin().catch(() => {});
    };
  }, [open, startFlow]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !prompt) return undefined;
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          window.clearInterval(id);
          api.cancelMsLogin().catch(() => {});
          setLocalError('Device code expired before sign-in completed. Please try again.');
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, prompt]);

  if (!open) return null;

  const activeError = errorMessage || localError;

  const handleClose = () => {
    api.cancelMsLogin().catch(() => {});
    onClose();
  };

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
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedOpened(false);
    }, 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ms-login-title"
    >
      <div className="glass-popover w-full max-w-[400px] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 21 21" className="h-4 w-4 shrink-0" aria-hidden="true">
              <rect x="1" y="1" width="9" height="9" fill="#F25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
              <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
              <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
            </svg>
            <h2
              id="ms-login-title"
              className="font-display text-[13px] font-bold uppercase tracking-[0.12em] text-zinc-100"
            >
              MICROSOFT LOGIN
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-8 font-mono-code text-[11px] uppercase tracking-[0.12em] text-zinc-400">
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
                  onClick={handleClose}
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
              <div className="rounded-xl border border-white/[0.09] bg-black/50 px-4 py-5 text-center">
                <div className="font-mono-code text-[9.5px] font-semibold uppercase tracking-[0.2em] text-zinc-500 mb-2">
                  DEVICE CODE
                </div>
                <div
                  id="ms-device-code"
                  className="font-mono-code text-[30px] font-semibold tracking-[0.24em] text-[var(--ll-accent)] select-all"
                >
                  {prompt.userCode}
                </div>
                <div className="mt-2 font-mono-code text-[10.5px] text-zinc-500">
                  {prompt.verificationUri.replace('https://', '')}
                </div>
              </div>

              <button
                id="ms-copy-open-btn"
                type="button"
                onClick={handleCopyAndOpen}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg accent-btn px-4 font-display text-[12px] font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer"
              >
                {copiedOpened ? (
                  <>
                    <Check className="h-4 w-4" />
                    COPIED & OPENED
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    COPY CODE & OPEN
                    <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-between border-t border-white/[0.07] pt-3 font-mono-code text-[10.5px] uppercase tracking-wider">
                <span className="inline-flex items-center gap-2 text-zinc-400">
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--ll-accent)]" />
                  WAITING
                </span>
                <span className="text-zinc-500">{formatCountdown(remaining)}</span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
