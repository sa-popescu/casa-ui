// Views that must survive a reload of the dashboard iframe.
//
// The iframe document is served from /casaui_static/index.html. Any other path
// reloads into a Home Assistant 404 (/bebe) or into Home Assistant's own
// frontend (/home), because that is what the server returns for them. The live
// camera player reloads the page as its last resort, so the views listed here
// keep the document path and carry the view in the `route` query parameter.

export const BABY_MONITOR_ROUTE = '/bebe';

const STANDALONE_ROUTES: ReadonlySet<string> = new Set([BABY_MONITOR_ROUTE]);
const ROUTE_PARAM = 'route';

// Captured when the module is first evaluated, which is at startup and before
// any in-app navigation has replaced the document path.
const entryPath = typeof window !== 'undefined' ? window.location.pathname : '/';
const entrySearch = typeof window !== 'undefined' ? window.location.search : '';

export function isStandaloneRoute(path: unknown): path is string {
  return typeof path === 'string' && STANDALONE_ROUTES.has(path);
}

export function readStandaloneRoute(search: string): string | null {
  const value = new URLSearchParams(search).get(ROUTE_PARAM);
  return isStandaloneRoute(value) ? value : null;
}

// Keeps whatever the entry URL carried (the ?v= cache buster) and adds the view.
export function buildStandaloneLocation(route: string) {
  const params = new URLSearchParams(entrySearch);
  params.set(ROUTE_PARAM, route);
  return { pathname: entryPath, search: `?${params.toString()}` };
}

// Back to the dashboard from a standalone view, still at the document path so a
// reload of the iframe keeps working.
export function buildDashboardLocation() {
  const params = new URLSearchParams(entrySearch);
  params.delete(ROUTE_PARAM);
  const search = params.toString();
  return { pathname: entryPath, search: search ? `?${search}` : '' };
}
