/**
 * The TV page lives under Media: /media?tab=tv. A query rather than a nested
 * path, because the shell treats /media/<anything> as a detail page and hides
 * the phone tab bar there. Works for browser routes and for the hash routes of
 * embedded installs (#/media?tab=tv). Kept apart from the page so the shell
 * can import it without pulling the lazily loaded page into the main bundle.
 */
export const TV_ROUTE = '/media?tab=tv';

function isTvLocation(url: URL) {
  const segments = url.pathname.toLowerCase().split('/').filter(Boolean);
  return segments.includes('media') && url.searchParams.get('tab')?.toLowerCase() === 'tv';
}

export function isTvNavigationTarget(route: string) {
  const value = route.trim();
  if (!value) return false;
  try {
    const url = new URL(value, 'http://dashboard.local');
    if (isTvLocation(url)) return true;
    const hash = url.hash.replace(/^#/, '');
    return hash ? isTvLocation(new URL(hash.startsWith('/') ? hash : `/${hash}`, 'http://dashboard.local')) : false;
  } catch {
    return false;
  }
}
