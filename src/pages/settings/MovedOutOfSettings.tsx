// The redirect drawn at an old Settings address whose page now lives
// elsewhere; settingsRoutes.ts says which addresses those are.

import { useEffect } from 'react';

/** An old address of a page that moved out of Settings: goes there at once. */
export function MovedOutOfSettings({ to, onNavigate }: { to: string; onNavigate?: (path: string) => void }) {
  useEffect(() => {
    onNavigate?.(to);
  }, [onNavigate, to]);
  return null;
}
