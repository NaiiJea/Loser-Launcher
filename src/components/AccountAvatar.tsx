import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import type { Account } from '../types/launcher';

export function PlayerAvatar({ username, size = 32 }: { username: string; size?: number }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [username]);

  if (failed || !username) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-[10px] border border-white/[0.12] bg-white/[0.05] text-zinc-400"
      >
        <User className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={`https://mc-heads.net/avatar/${encodeURIComponent(username)}/64`}
      alt={username}
      width={size}
      height={size}
      style={{ width: size, height: size, imageRendering: 'pixelated' }}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-[10px] border border-white/[0.14] bg-zinc-900 object-cover"
    />
  );
}

export function AccountBadge({ accountType }: { accountType: Account['accountType'] }) {
  const online = accountType === 'Microsoft';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-wider leading-tight ${
        online ? 'bg-white/[0.1] text-white' : 'bg-white/[0.04] text-zinc-400'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          online ? 'bg-[#34d399]' : 'border border-zinc-500 bg-transparent'
        }`}
      />
      {online ? 'ONLINE' : 'OFFLINE'}
    </span>
  );
}
