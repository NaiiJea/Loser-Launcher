import { useEffect, useState } from 'react';
import { AlertTriangle, Check, FolderOpen, Loader2, RotateCcw } from 'lucide-react';
import { api, formatError } from '../lib/tauri';
import type { JavaInstallation } from '../types/launcher';

interface JavaRuntimeSelectorProps {
  value: string | null;
  onChange: (nextPath: string | null) => void;
  runtimes: JavaInstallation[];
  autoLabel?: string;
  expectedMajor?: number | null;
  compact?: boolean;
  onNotify?: (msg: string, type?: 'info' | 'error') => void;
}

export function JavaRuntimeSelector({
  value,
  onChange,
  runtimes,
  autoLabel = 'Auto (match Minecraft version)',
  expectedMajor = null,
  compact = false,
  onNotify,
}: JavaRuntimeSelectorProps) {
  const [validating, setValidating] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [validatedInfo, setValidatedInfo] = useState<JavaInstallation | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const trimmedValue = (value ?? '').trim();
  const matchedRuntime = trimmedValue
    ? runtimes.find((j) => j.path === trimmedValue) ?? null
    : null;

  useEffect(() => {
    setValidationError(null);
    if (!trimmedValue) {
      setValidatedInfo(null);
      return;
    }
    if (matchedRuntime) {
      setValidatedInfo(matchedRuntime);
      return;
    }
    setValidatedInfo(null);
  }, [trimmedValue, matchedRuntime]);

  const validatePath = async (targetPath: string) => {
    const cleaned = targetPath.trim();
    if (!cleaned) {
      setValidatedInfo(null);
      setValidationError(null);
      return;
    }
    setValidating(true);
    setValidationError(null);
    try {
      const info = await api.validateJavaExecutable(cleaned);
      setValidatedInfo(info);
      onChange(info.path);
    } catch (err) {
      setValidatedInfo(null);
      const msg = formatError(err, 'Invalid Java executable');
      setValidationError(msg);
      onNotify?.(msg, 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleBrowse = async () => {
    setBrowsing(true);
    try {
      const picked = await api.pickJavaExecutable();
      if (!picked) return;
      onChange(picked);
      await validatePath(picked);
    } catch (err) {
      const msg = formatError(err, 'Failed to open file picker');
      setValidationError(msg);
      onNotify?.(msg, 'error');
    } finally {
      setBrowsing(false);
    }
  };

  const dropdownValue = trimmedValue === '' ? '' : matchedRuntime ? matchedRuntime.path : '__custom__';
  const activeInfo = matchedRuntime ?? validatedInfo;
  const hasMismatch =
    expectedMajor !== null &&
    activeInfo !== null &&
    activeInfo.majorVersion !== expectedMajor;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <select
          value={dropdownValue}
          onChange={(e) => {
            const next = e.target.value;
            if (next === '') {
              onChange(null);
            } else if (next === '__custom__') {
              onChange(trimmedValue);
            } else {
              onChange(next);
            }
          }}
          className={`min-w-0 flex-1 rounded-[10px] bg-white/[0.045] px-3 text-[11.5px] text-zinc-100 focus:bg-white/[0.07] focus:outline-none transition-colors tabular-nums ${
            compact ? 'bento-input h-8 font-mono-code' : 'h-9'
          }`}
        >
          <option value="" className="bg-[#111116] text-zinc-100">
            {autoLabel}
          </option>
          {runtimes.map((j) => (
            <option
              key={j.path}
              value={j.path}
              className="bg-[#111116] text-zinc-100"
            >
              Java {j.majorVersion} ({j.versionString}) · {j.vendor}
              {j.isManaged ? ' [Managed]' : ''}
            </option>
          ))}
          {dropdownValue === '__custom__' && (
            <option value="__custom__" className="bg-[#111116] text-zinc-100">
              Custom path{activeInfo ? ` · Java ${activeInfo.majorVersion} (${activeInfo.versionString})` : ''}
            </option>
          )}
        </select>

        {trimmedValue && (
          <button
            type="button"
            onClick={() => onChange(null)}
            title="Reset to Auto"
            className={`inline-flex shrink-0 items-center gap-1 rounded-[10px] bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer ${
              compact ? 'h-8' : 'h-9'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            Auto
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={value ?? ''}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next.length === 0 ? null : next);
          }}
          onBlur={() => {
            if (trimmedValue && !matchedRuntime) {
              void validatePath(trimmedValue);
            }
          }}
          placeholder="Path to java / javaw executable (leave empty for Auto)"
          className={`min-w-0 flex-1 rounded-[10px] bg-white/[0.035] px-3 text-[11.5px] text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.065] focus:outline-none transition-colors ${
            compact ? 'bento-input h-8 font-mono-code text-[11px]' : 'h-8.5'
          }`}
        />
        <button
          type="button"
          onClick={handleBrowse}
          disabled={browsing || validating}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-[10px] bg-white/[0.06] px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.12] hover:text-white disabled:opacity-60 transition-colors cursor-pointer ${
            compact ? 'h-8' : 'h-8.5'
          }`}
        >
          {browsing ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <FolderOpen className="h-3 w-3" />
          )}
          Browse…
        </button>
      </div>

      {(validating || validationError || activeInfo) && (
        <div className="flex items-center gap-1.5 text-[10.5px] leading-tight tabular-nums">
          {validating ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />
              <span className="text-zinc-400">Validating Java executable…</span>
            </>
          ) : validationError ? (
            <>
              <AlertTriangle className="h-3 w-3 shrink-0 text-[#f87171]" />
              <span className="truncate text-[#f87171]" title={validationError}>
                {validationError}
              </span>
            </>
          ) : hasMismatch ? (
            <>
              <AlertTriangle className="h-3 w-3 shrink-0 text-[#fbbf24]" />
              <span className="truncate text-[#fbbf24]">
                Java {activeInfo?.majorVersion} ({activeInfo?.versionString}) selected · expected Java {expectedMajor}
              </span>
            </>
          ) : (
            <>
              <Check className="h-3 w-3 shrink-0 text-[#34d399]" />
              <span className="truncate text-zinc-300" title={activeInfo?.path}>
                Detected Java {activeInfo?.majorVersion} ({activeInfo?.versionString}) · {activeInfo?.vendor}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
