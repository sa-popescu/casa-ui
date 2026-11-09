// The signed-in person's picture on the hub's profile row, or their initial
// when there is no picture or it fails to load.

import { useState } from 'react';

export function ProfileAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().slice(0, 1).toUpperCase() || '?';
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color:var(--ui-fill-secondary)] text-sm font-semibold text-[color:var(--ui-text-secondary)]">
      {avatarUrl && !failed ? (
        <img src={avatarUrl} alt={name} className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        initials
      )}
    </span>
  );
}
