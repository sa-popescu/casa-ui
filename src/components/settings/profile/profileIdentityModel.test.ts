import { describe, expect, it } from 'vitest';
import type { ProfileHouseMember } from '../settingsHouseAccessModel';
import {
  describeConnection,
  findCurrentMember,
  initialsOf,
  resolveProfileIdentity,
} from './profileIdentityModel';

/**
 * Who the profile shows: the member it belongs to, the words printed for
 * them with their fallbacks, and the connection label.
 */

type Translate = Parameters<typeof resolveProfileIdentity>[1];
const t = ((key: string) => `[${key}]`) as Translate;

const elena: ProfileHouseMember = { id: 'person.elena', name: 'Elena', userId: 'user-1' };
const marco: ProfileHouseMember = { id: 'person.marco', name: 'Marco', userId: 'user-2', roleLabel: 'Member' };

describe('findCurrentMember', () => {
  it('takes the member marked current first', () => {
    expect(findCurrentMember([elena, { ...marco, isCurrent: true }], 'user-1')?.id).toBe('person.marco');
  });

  it('then the member signed in with the user id, then the first one', () => {
    expect(findCurrentMember([elena, marco], 'user-2')?.id).toBe('person.marco');
    expect(findCurrentMember([elena, marco], 'user-9')?.id).toBe('person.elena');
    expect(findCurrentMember([elena, marco], undefined)?.id).toBe('person.elena');
    expect(findCurrentMember([], 'user-1')).toBeUndefined();
  });

  it('does not match a member without a user id to a missing one', () => {
    const guest: ProfileHouseMember = { id: 'person.guest', name: 'Guest' };
    expect(findCurrentMember([elena, guest], undefined)?.id).toBe('person.elena');
  });
});

describe('initialsOf', () => {
  it('takes the first letter of up to two words, in capitals', () => {
    expect(initialsOf('elena rossi bianchi')).toBe('ER');
    expect(initialsOf('  Marco  ')).toBe('M');
  });

  it('falls back to U for an empty name', () => {
    expect(initialsOf('')).toBe('U');
    expect(initialsOf('   ')).toBe('U');
  });
});

describe('resolveProfileIdentity', () => {
  it('prefers what the account says over the house member', () => {
    expect(
      resolveProfileIdentity(
        { userAvatarAlt: ' Elena Rossi ', userEmail: 'elena@example.com', userRoleLabel: 'Owner', currentMember: marco },
        t,
      ),
    ).toEqual({
      displayName: 'Elena Rossi',
      displayEmail: 'elena@example.com',
      displayRole: 'Owner',
      displayInitials: 'ER',
    });
  });

  it('uses the house member, then the translated fallbacks', () => {
    expect(resolveProfileIdentity({ userAvatarAlt: '  ', currentMember: marco }, t)).toEqual({
      displayName: 'Marco',
      displayEmail: '[profile.fallback.account]',
      displayRole: 'Member',
      displayInitials: 'M',
    });
    expect(resolveProfileIdentity({ currentMember: undefined }, t)).toMatchObject({
      displayName: '[profile.fallback.name]',
      displayEmail: '[profile.fallback.account]',
      displayRole: '[profile.fallback.role]',
    });
  });
});

describe('describeConnection', () => {
  it('labels each Home Assistant status and marks only a live connection as connected', () => {
    expect(describeConnection('connected', t)).toEqual({ isConnected: true, label: '[profile.status.connected]' });
    expect(describeConnection('reauth_required', t)).toEqual({ isConnected: false, label: '[profile.status.reauth]' });
    expect(describeConnection('error', t)).toEqual({ isConnected: false, label: '[profile.status.unavailable]' });
    expect(describeConnection('disconnected', t).label).toBe('[profile.status.disconnected]');
  });
});
