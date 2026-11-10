// Moves the browser to a path of the app and tells the router about it. Used
// when the page is not given a navigation of its own by the board.

export function navigateTo(path: string) {
  if (typeof window === 'undefined') {
    return;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const currentRoute = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (normalized === currentRoute) {
    return;
  }

  window.history.pushState({}, '', normalized);
  window.dispatchEvent(new PopStateEvent('popstate'));
  console.log(`Navigating to ${normalized}`);
}
