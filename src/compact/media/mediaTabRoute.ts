/**
 * The Radio page, the music library and the podcasts live under Media, like
 * TV: /media?tab=radio, ?tab=library and ?tab=podcasts. A query rather than a nested path,
 * because the shell treats /media/<anything> as a detail page and hides the
 * phone tab bar there. Works for browser routes and for the hash routes of
 * embedded installs. Kept apart from the pages so the shell can import it
 * without pulling the lazily loaded pages into the main bundle.
 */
export type MediaTab = 'tv' | 'radio' | 'library' | 'podcasts';

export const MEDIA_ROUTE = '/media';
export const RADIO_ROUTE = '/media?tab=radio';
export const LIBRARY_ROUTE = '/media?tab=library';
export const PODCASTS_ROUTE = '/media?tab=podcasts';

const MEDIA_TABS: readonly MediaTab[] = ['tv', 'radio', 'library', 'podcasts'];

function tabOfLocation(url: URL): MediaTab | null {
  const segments = url.pathname.toLowerCase().split('/').filter(Boolean);
  if (!segments.includes('media')) return null;
  const tab = url.searchParams.get('tab')?.toLowerCase();
  return MEDIA_TABS.find((candidate) => candidate === tab) ?? null;
}

/** Which Media tab a route opens, or null for Media itself and other pages. */
export function mediaTabOf(route: string): MediaTab | null {
  const value = route.trim();
  if (!value) return null;
  try {
    const url = new URL(value, 'http://dashboard.local');
    const direct = tabOfLocation(url);
    if (direct) return direct;
    const hash = url.hash.replace(/^#/, '');
    return hash ? tabOfLocation(new URL(hash.startsWith('/') ? hash : `/${hash}`, 'http://dashboard.local')) : null;
  } catch {
    return null;
  }
}

export function isRadioNavigationTarget(route: string) {
  return mediaTabOf(route) === 'radio';
}

export function isLibraryNavigationTarget(route: string) {
  return mediaTabOf(route) === 'library';
}

export function isPodcastsNavigationTarget(route: string) {
  return mediaTabOf(route) === 'podcasts';
}
