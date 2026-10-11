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

// The view the document was loaded straight onto, if any: the view's own Home
// Assistant panel, or a reload of the iframe while it showed.
export function readEntryStandaloneRoute(): string | null {
  return readStandaloneRoute(entrySearch);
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

// Marks the history entry the app pushes when it opens a standalone view from
// its own navigation. Only such an entry has the app's previous page right
// behind it; a view reached by a deep link or a fresh load does not.
const OPENED_IN_APP_KEY = 'casaui.standaloneOpenedInApp';

export function buildStandaloneNavigationState() {
  return { [OPENED_IN_APP_KEY]: true };
}

export function wasOpenedInApp(state: unknown) {
  return (
    Boolean(state) &&
    typeof state === 'object' &&
    (state as Record<string, unknown>)[OPENED_IN_APP_KEY] === true
  );
}

type StandaloneNavigate = {
  (delta: number): void | Promise<void>;
  (to: { pathname: string; search: string }, options: { replace: boolean }): void | Promise<void>;
};

// Leaves a standalone view: a step back in history when the app opened it, so
// the user lands where they were (and the browser's Back agrees); otherwise
// the dashboard's Home, replacing the view's entry.
export function leaveStandaloneRoute(navigate: StandaloneNavigate, state: unknown) {
  if (wasOpenedInApp(state)) {
    void navigate(-1);
    return;
  }
  void navigate(buildDashboardLocation(), { replace: true });
}
