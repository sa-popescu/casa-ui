import { useEffect } from 'react';

// The part of the Screen Wake Lock API this hook uses, typed locally so a
// browser (or a test) without it is just a missing property.
type WakeLockSentinelLike = {
  readonly released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
};

type WakeLockLike = {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
};

function readWakeLock(): WakeLockLike | null {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return null;
  const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
  return wakeLock && typeof wakeLock.request === 'function' ? wakeLock : null;
}

function releaseQuietly(sentinel: WakeLockSentinelLike) {
  if (sentinel.released) return;
  sentinel.release().catch(() => undefined);
}

// Keeps the screen on while `active` is true and the page is visible. The
// browser drops the lock whenever the page is hidden, so it is asked for again
// each time the page becomes visible. Where the API is missing or the request
// is refused (an older browser, a permissions policy, battery saver) nothing
// happens and nothing is shown: the screen simply follows its own timeout.
export function useScreenWakeLock(active: boolean) {
  useEffect(() => {
    const wakeLock = readWakeLock();
    if (!active || !wakeLock) return;

    let disposed = false;
    let requesting = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = async () => {
      if (disposed || requesting || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      requesting = true;
      try {
        const next = await wakeLock.request('screen');
        if (disposed) {
          releaseQuietly(next);
          return;
        }
        next.addEventListener('release', () => {
          if (sentinel === next) sentinel = null;
        });
        sentinel = next.released ? null : next;
      } catch {
        // Refused; the next visibility change tries again.
      } finally {
        requesting = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinel) releaseQuietly(sentinel);
      sentinel = null;
    };
  }, [active]);
}
