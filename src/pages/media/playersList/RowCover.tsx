/**
 * The small picture at the start of a row: the cover of what plays, or the
 * icon of the device when there is none.
 */
import React from 'react';
import type { LucideIcon } from 'lucide-react';

export function RowCover({ url, icon: Icon }: { url: string | null | undefined; icon: LucideIcon }) {
  // A cover that does not load gives way to the icon, not to a broken image.
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  return (
    <span className="media-artwork flex h-12 w-12 shrink-0 items-center justify-center text-[color:var(--ui-text-tertiary)]" aria-hidden="true">
      {url && failedUrl !== url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailedUrl(url)} />
      ) : (
        <Icon size={20} strokeWidth={1.6} />
      )}
    </span>
  );
}
