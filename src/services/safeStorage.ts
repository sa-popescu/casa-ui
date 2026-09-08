/**
 * Guarded access to Web Storage.
 *
 * Domus UI renders inside an iframe in the Home Assistant panel, and browsers
 * configured to block site data throw a `SecurityError` on the
 * `window.localStorage` property access itself, not merely on read and write.
 * Several call sites read storage from a `useState` initializer during the very
 * first render, so an unguarded access takes the whole dashboard to the error
 * boundary instead of degrading to "no saved preferences".
 *
 * Every helper here fails soft: reads return null, writes report false, and the
 * caller carries on with defaults.
 */

export function getSafeStorage(kind: 'local' | 'session' = 'local'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage;
    // Touching the property is enough to throw; reading length confirms it is usable.
    void storage.length;
    return storage;
  } catch {
    return null;
  }
}

export function safeGetItem(storage: Storage | null | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(
  storage: Storage | null | undefined,
  key: string,
  value: string,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // Blocked storage, or the quota is exhausted. Neither is worth failing on.
    return false;
  }
}

export function safeRemoveItem(storage: Storage | null | undefined, key: string): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
