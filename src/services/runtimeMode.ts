import { APP_URL_PATH } from '../navigation/servedPaths';

// How this copy of Casa UI is running.
//
//   panel       inside a frame. In Home Assistant's panel the parent page
//               holds the session and every call goes through the bridge.
//   standalone  a page of its own at or under APP_URL_PATH, on Home
//               Assistant's own address.
//   external    any other page of its own: the dev server, or the built
//               files opened from somewhere else.
//
// "Standalone" here is about the page. The views that survive a reload of
// the panel's frame (navigation/standaloneRoutes.ts) are a different thing.
export type RuntimeMode = 'panel' | 'standalone' | 'external';

function isUnderAppPath(pathname: string) {
  // The slash keeps a neighbour such as /casaui_application out.
  return pathname === APP_URL_PATH || pathname.startsWith(`${APP_URL_PATH}/`);
}

// Read on every call: tests move the page, and a guard must never answer from
// a value captured before the page knew where it was.
export function resolveRuntimeMode(): RuntimeMode {
  if (typeof window === 'undefined') {
    return 'external';
  }
  // A frame wins over the address. Whatever the path says, a framed copy
  // shares its storage with the page around it and must behave as the panel.
  if (window.parent !== window) {
    return 'panel';
  }
  return isUnderAppPath(window.location.pathname) ? 'standalone' : 'external';
}

export function isPanelRuntime() {
  return resolveRuntimeMode() === 'panel';
}

// The router's base: the standalone page lives under APP_URL_PATH, the other
// two at the root of whatever serves them.
export function routerBasename(mode: RuntimeMode = resolveRuntimeMode()) {
  return mode === 'standalone' ? APP_URL_PATH : '/';
}

// An in-app path as the browser's address bar has it: '/rooms' is
// '/casaui_app/rooms' on the standalone page and '/rooms' elsewhere.
export function appPath(path: string, mode: RuntimeMode = resolveRuntimeMode()) {
  const absolute = path.startsWith('/') ? path : `/${path}`;
  return mode === 'standalone' ? `${APP_URL_PATH}${absolute}` : absolute;
}
