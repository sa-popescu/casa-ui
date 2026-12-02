import { describe, expect, it } from 'vitest';
import { validatePanelApiMessage } from './panelBridgeAllowList';

const ENDPOINT = 'https://web.push.apple.com/QGm2s';
const KEY = 'BOr6-l6S2Y3dQ0xK_abcdefghijklmnop';

describe('the push messages the app sends', () => {
  it('passes exactly their documented shapes', () => {
    expect(validatePanelApiMessage({ type: 'casaui/push/key' })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/push/key', endpoint: ENDPOINT })).toBe(true);
    expect(
      validatePanelApiMessage({ type: 'casaui/push/subscribe', endpoint: ENDPOINT, p256dh: KEY, auth: 'abcdefghijklmnop', label: 'Casa UI · iPhone' }),
    ).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/push/unsubscribe', endpoint: ENDPOINT })).toBe(true);
    expect(validatePanelApiMessage({ type: 'casaui/push/test', endpoint: ENDPOINT })).toBe(true);
  });

  it('refuses anything else', () => {
    expect(validatePanelApiMessage({ type: 'casaui/push/key', endpoint: 'http://example.com' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/push/test', endpoint: ENDPOINT, user_id: 'x' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/push/subscribe', endpoint: ENDPOINT, p256dh: 'short', auth: KEY })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/push/unsubscribe' })).toBe(false);
    expect(validatePanelApiMessage({ type: 'casaui/push/test', endpoint: `https://${'a'.repeat(1100)}` })).toBe(false);
  });
});
