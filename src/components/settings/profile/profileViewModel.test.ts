import { describe, expect, it } from 'vitest';
import {
  PROFILE_SUBPAGE_TITLE_KEYS,
  profilePathByView,
  resolveInitialView,
  resolveProfileView,
  resolveProfileViewFromRoute,
  type ProfileView,
} from './profileViewModel';

/**
 * The Profile's addresses: which view each one opens, what happens to an
 * address the profile does not know, and the address each view writes back.
 */

describe('resolveProfileViewFromRoute', () => {
  it('reads each nested view from its address', () => {
    expect(resolveProfileViewFromRoute('/profile')).toBe('overview');
    expect(resolveProfileViewFromRoute('/profile/personal')).toBe('personal');
    expect(resolveProfileViewFromRoute('/profile/activity')).toBe('activity');
    expect(resolveProfileViewFromRoute('/profile/devices')).toBe('devices');
    expect(resolveProfileViewFromRoute('/profile/security')).toBe('security');
    expect(resolveProfileViewFromRoute('/profile/themes')).toBe('themes');
  });

  it('ignores a trailing slash, the query and the fragment', () => {
    expect(resolveProfileViewFromRoute('/profile/devices/')).toBe('devices');
    expect(resolveProfileViewFromRoute('/profile/themes?from=settings')).toBe('themes');
    expect(resolveProfileViewFromRoute('/profile#top')).toBe('overview');
  });

  it('has no view for a missing or an unknown address', () => {
    expect(resolveProfileViewFromRoute(undefined)).toBeNull();
    expect(resolveProfileViewFromRoute('')).toBeNull();
    expect(resolveProfileViewFromRoute('/profile/language')).toBeNull();
    expect(resolveProfileViewFromRoute('/settings')).toBeNull();
  });
});

describe('resolveProfileView', () => {
  it('prefers the address over the requested section', () => {
    expect(resolveProfileView('/profile/personal', 'security')).toBe('personal');
    expect(resolveProfileView('/profile', 'movements')).toBe('overview');
  });

  it('falls back to the section when the address names no view', () => {
    expect(resolveProfileView(undefined, 'movements')).toBe('activity');
    expect(resolveProfileView('/profile/language', 'security')).toBe('security');
    expect(resolveProfileView(undefined, 'members')).toBe('overview');
    expect(resolveProfileView(undefined, undefined)).toBe('overview');
  });

  it('opens a section on its own view', () => {
    expect(resolveInitialView('movements')).toBe('activity');
    expect(resolveInitialView('security')).toBe('security');
    expect(resolveInitialView('members')).toBe('overview');
  });
});

describe('profilePathByView', () => {
  it('writes back an address that opens the same view', () => {
    for (const view of Object.keys(profilePathByView) as ProfileView[]) {
      expect(resolveProfileViewFromRoute(profilePathByView[view])).toBe(view);
    }
  });

  it('titles every nested view', () => {
    expect(Object.keys(PROFILE_SUBPAGE_TITLE_KEYS).sort()).toEqual(
      ['activity', 'devices', 'personal', 'security', 'themes'],
    );
  });
});
