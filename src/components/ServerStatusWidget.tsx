import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Server, Users, Check, Edit2 } from 'lucide-react';
import { api } from '../lib/tauri';
import type { ServerStatus } from '../types/launcher';

interface ServerStatusWidgetProps {
  serverIp: string;
  onChangeIp: (ip: string) => void;
}

export function ServerStatusWidget({ serverIp, onChangeIp }: ServerStatusWidgetProps) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftIp, setDraftIp] = useState(serverIp);

  const loadStatus = useCallback(async (ip: string) => {
    const target = ip.trim();
    if (!target) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const res = await api.fetchServerStatus(target);
      setStatus(res);
    } catch {
      setStatus({
        ip: target,
        online: false,
        hostname: target,
        motd: 'Unable to reach status API',
        playersOnline: 0,
        playersMax: 0,
        version: null,
        icon: null,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setDraftIp(serverIp);
    loadStatus(serverIp);
  }, [serverIp, loadStatus]);

  const handleSaveIp = () => {
    const next = draftIp.trim();
    setEditing(false);
    if (next && next !== serverIp) {
      onChangeIp(next);
    } else if (next) {
      loadStatus(next);
    }
  };

  return (
    <div className="surface-card rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-[12px] font-medium text-zinc-400">
          <Server className="h-3.5 w-3.5 text-zinc-500" />
          <span>Server Status</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors"
            title="Change server IP"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => loadStatus(serverIp)}
            disabled={loading}
            className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-50 transition-colors"
            title="Refresh server status"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {editing ? (
        <div className="flex items-center gap-2 mb-3">
          <input
            type="text"
            value={draftIp}
            onChange={(e) => setDraftIp(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveIp();
              if (e.key === 'Escape') setEditing(false);
            }}
            placeholder="mc.hypixel.net"
            className="surface-input h-8 flex-1 rounded-lg px-2.5 font-mono-code text-[12px]"
            autoFocus
          />
          <button
            type="button"
            onClick={handleSaveIp}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#22C55E] text-[#04150B] hover:bg-[#16A34A]"
            aria-label="Save server IP"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 mb-2.5">
          {status?.icon ? (
            <img
              src={status.icon}
              alt=""
              className="h-9 w-9 shrink-0 rounded-md border border-white/[0.08] bg-[#0F1114]"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#0F1114] text-zinc-500">
              <Server className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-mono-code text-[13px] font-medium text-zinc-100">
                {serverIp || 'Not configured'}
              </span>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  loading
                    ? 'bg-[#F59E0B]'
                    : status?.online
                      ? 'bg-[#22C55E]'
                      : 'bg-zinc-600'
                }`}
              />
            </div>
            <div className="truncate text-[11.5px] text-zinc-500">
              {loading
                ? 'Pinging server...'
                : status?.motd || (status?.online ? 'Online' : 'Offline or unreachable')}
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11.5px]">
        <span className="flex items-center gap-1.5 font-mono-code text-zinc-300">
          <Users className="h-3.5 w-3.5 text-zinc-500" />
          {status?.online
            ? `${status.playersOnline.toLocaleString()} / ${status.playersMax.toLocaleString()}`
            : '— / —'}
        </span>
        <span className="font-mono-code text-zinc-500 truncate max-w-[140px]">
          {status?.version ?? 'api.mcsrvstat.us'}
        </span>
      </div>
    </div>
  );
}
