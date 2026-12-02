import { describe, expect, it } from 'vitest';
import { applicationServerKey, subscriptionLabel } from './AppNotificationsSettings';

describe("the installed app's notifications", () => {
  it('turns the base64url key into the bytes the push manager takes', () => {
    expect([...applicationServerKey('BP8A_-0')]).toEqual([4, 255, 0, 255, 237]);
  });

  it('names the subscription after the kind of device', () => {
    expect(subscriptionLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('Casa UI · iPhone');
    expect(subscriptionLabel('Mozilla/5.0 (Linux; Android 15)')).toBe('Casa UI · Android');
    expect(subscriptionLabel('curl/8')).toBe('Casa UI');
  });
});
