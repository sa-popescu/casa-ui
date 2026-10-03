import { useSyncExternalStore } from 'react';

/**
 * The parts of the app a home may not use (no irrigation, no television, no
 * alarm): each can be left out of the menu, on this device. Home, Rooms and
 * Media always show. Stored in this browser, like the appearance.
 */

// Menu ids: the TV entry and the routes that can be left out.
export const OPTIONAL_MENU_MODULES = ['tv', 'security', 'consumi', 'automation', 'appgallery'] as const;
export type OptionalMenuModule = (typeof OPTIONAL_MENU_MODULES)[number];

const STORAGE_KEY = 'casaui.menu.hidden.v1';
const listeners = new Set<() => void>();

function read(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function parseHiddenMenuModules(raw: string): ReadonlySet<OptionalMenuModule> {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    const ids = Array.isArray(value) ? value : [];
    return new Set(OPTIONAL_MENU_MODULES.filter((id) => ids.includes(id)));
  } catch {
    return new Set();
  }
}

export function setMenuModuleHidden(id: OptionalMenuModule, hidden: boolean) {
  const next = new Set(parseHiddenMenuModules(read()));
  if (hidden) next.add(id);
  else next.delete(id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
  } catch {
    // Not remembered; nothing to tell the menu either.
    return;
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab of this browser changed it.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

let cached: { raw: string; value: ReadonlySet<OptionalMenuModule> } = { raw: '', value: new Set() };

/** The menu entries left out on this device; follows the setting as it changes. */
export function useHiddenMenuModules(): ReadonlySet<OptionalMenuModule> {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  if (cached.raw !== raw) cached = { raw, value: parseHiddenMenuModules(raw) };
  return cached.value;
}
