// The Casa UI pages a Home Assistant address below the panel opens, so a push
// notification can lead somewhere: https://<ha>/casaui/ebloc opens the
// Consumption page, /casaui/activitate the activity sheet.
//
// The names are Romanian, like the house's notifications, and one path
// segment each (the bridge forwards nothing longer). casaui.notify's `page`
// takes the same names: NOTIFY_PAGES in
// custom_components/casaui/notification_engine.py keeps the same list, and
// panelDeepLinks.test.ts checks the two agree.
//
// The baby monitor (/bebe) is a standalone view and is handled apart
// (standaloneRoutes.ts).

export type PanelDeepLinkTarget =
  | { kind: 'activity' }
  | { kind: 'route'; route: string }
  // One notification's own page: what it said, what it is about, its buttons.
  | { kind: 'notification'; id: string };

const NOTIFICATION_PATH = /^\/notificare-([0-9a-f]{16})$/;

const PANEL_DEEP_LINKS: Readonly<Record<string, PanelDeepLinkTarget>> = {
  '/acasa': { kind: 'route', route: '/home' },
  '/activitate': { kind: 'activity' },
  '/camere': { kind: 'route', route: '/rooms' },
  '/dispozitive': { kind: 'route', route: '/equipment' },
  '/media': { kind: 'route', route: '/media' },
  '/securitate': { kind: 'route', route: '/security' },
  '/consum': { kind: 'route', route: '/consumi' },
  '/automatizari': { kind: 'route', route: '/automations' },
  '/setari': { kind: 'route', route: '/settings' },
  '/notificari': { kind: 'route', route: '/settings/notifications' },
  '/conturi': { kind: 'route', route: '/settings/services' },
  // The maintenance and its payments, which everyone in the house may read.
  '/ebloc': { kind: 'route', route: '/consumi' },
  // What Casa UI's supervisor fixed and found (administrators).
  '/supraveghetor': { kind: 'route', route: '/settings/ha/supervisor' },
  // The cars' papers and when they expire (administrators).
  '/masina': { kind: 'route', route: '/settings/services/masina' },
};

export const PANEL_DEEP_LINK_PAGES = Object.keys(PANEL_DEEP_LINKS).map((path) => path.slice(1));

export function resolvePanelDeepLink(path: unknown): PanelDeepLinkTarget | null {
  if (typeof path !== 'string') return null;
  const notification = NOTIFICATION_PATH.exec(path);
  if (notification) return { kind: 'notification', id: notification[1]! };
  return Object.prototype.hasOwnProperty.call(PANEL_DEEP_LINKS, path) ? PANEL_DEEP_LINKS[path]! : null;
}

// The installed app is opened by its own notifications (public/sw.js) on
// /casaui_app/?deschide=<what>, the same names as below the panel.
export const APP_OPEN_PARAM = 'deschide';

export function resolveAppOpenParam(search: string): PanelDeepLinkTarget | null {
  const value = new URLSearchParams(search).get(APP_OPEN_PARAM);
  return value && /^[a-z0-9-]{1,32}$/.test(value) ? resolvePanelDeepLink(`/${value}`) : null;
}

// The link arrives in App, often before the board has loaded: it waits here
// until the board listens, and only the latest one is kept.
type Listener = (target: PanelDeepLinkTarget) => void;
let pendingTarget: PanelDeepLinkTarget | null = null;
const listeners = new Set<Listener>();

export function deliverPanelDeepLink(target: PanelDeepLinkTarget) {
  if (listeners.size === 0) {
    pendingTarget = target;
    return;
  }
  listeners.forEach((listener) => listener(target));
}

export function subscribePanelDeepLinks(listener: Listener) {
  listeners.add(listener);
  if (pendingTarget) {
    const target = pendingTarget;
    pendingTarget = null;
    listener(target);
  }
  return () => {
    listeners.delete(listener);
  };
}
