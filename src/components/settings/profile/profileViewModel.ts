// The Profile page's views and their addresses, as pure functions: which view
// an address or a requested section opens, the address each view writes back,
// and the title a nested view's header shows.

import type { TranslationKey } from '../../../i18n/translations';
import type { ProfileSectionId } from '../profileModels';

// Theme and language are chosen in Settings › For me; the profile links there.
export type ProfileView = 'overview' | 'personal' | 'activity' | 'devices' | 'security' | 'themes';

/** The views reached from the overview, each with a header and a way back. */
export type ProfileSubpageView = Exclude<ProfileView, 'overview'>;

/** How the page is drawn: over the whole screen, or as a page of the shell. */
export type ProfilePresentation = 'overlay' | 'page';

export function resolveInitialView(section: ProfileSectionId | undefined): ProfileView {
  if (section === 'movements') {
    return 'activity';
  }
  if (section === 'security') {
    return 'security';
  }
  return 'overview';
}

export function resolveProfileViewFromRoute(route: string | undefined): ProfileView | null {
  if (!route) {
    return null;
  }
  const path = route.split(/[?#]/, 1)[0]!.replace(/\/+$/, '') || '/profile';
  if (path === '/profile/personal') return 'personal';
  if (path === '/profile/activity') return 'activity';
  if (path === '/profile/devices') return 'devices';
  if (path === '/profile/security') return 'security';
  if (path === '/profile/themes') return 'themes';
  return path === '/profile' ? 'overview' : null;
}

/**
 * The view the page opens on: the one its address names, else the one for
 * the section it was asked for. An address the profile does not know (such
 * as the retired /profile/language) counts as no address.
 */
export function resolveProfileView(
  route: string | undefined,
  section: ProfileSectionId | undefined,
): ProfileView {
  return resolveProfileViewFromRoute(route) ?? resolveInitialView(section);
}

export const profilePathByView: Record<ProfileView, string> = {
  overview: '/profile',
  personal: '/profile/personal',
  activity: '/profile/activity',
  devices: '/profile/devices',
  security: '/profile/security',
  themes: '/profile/themes',
};

export const PROFILE_SUBPAGE_TITLE_KEYS: Record<ProfileSubpageView, TranslationKey> = {
  personal: 'profile.view.personal',
  activity: 'profile.view.activity',
  devices: 'profile.view.devices',
  security: 'profile.view.security',
  themes: 'profile.view.themes',
};
