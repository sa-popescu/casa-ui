import { describe, expect, it, vi } from 'vitest';
import { isInHomeAssistantApp, openHaEmbeddedPage } from './haEmbeddedOpen';

function fakeWindow(bridge: Record<string, unknown> = {}) {
  const top = { location: { assign: vi.fn() } };
  const win = { ...bridge, top, location: { assign: vi.fn() } } as unknown as Window;
  return { win, top };
}

describe('isInHomeAssistantApp', () => {
  it('recognizes the iOS, Android and newer app bridges', () => {
    expect(isInHomeAssistantApp(fakeWindow({ webkit: { messageHandlers: { getExternalAuth: {} } } }).win)).toBe(true);
    expect(isInHomeAssistantApp(fakeWindow({ externalApp: {} }).win)).toBe(true);
    expect(isInHomeAssistantApp(fakeWindow({ externalAppV2: {} }).win)).toBe(true);
  });

  it('is false in a browser, Safari included', () => {
    expect(isInHomeAssistantApp(fakeWindow().win)).toBe(false);
    expect(isInHomeAssistantApp(fakeWindow({ webkit: { messageHandlers: {} } }).win)).toBe(false);
  });
});

describe('openHaEmbeddedPage', () => {
  it('opens the page inside Casa UI in a browser', () => {
    const { win, top } = fakeWindow();
    const navigate = vi.fn();
    openHaEmbeddedPage('add-integration', navigate, { win });
    expect(navigate).toHaveBeenCalledWith('/settings/ha/open/add-integration');
    expect(top.location.assign).not.toHaveBeenCalled();
  });

  it('opens the page in the whole app window in the Home Assistant app, where a frame stays on Loading', () => {
    const { win, top } = fakeWindow({ webkit: { messageHandlers: { getExternalAuth: {} } } });
    const navigate = vi.fn();
    openHaEmbeddedPage('add-integration', navigate, { win });
    expect(top.location.assign).toHaveBeenCalledWith('/config/integrations/dashboard');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('uses the add-ons address this Home Assistant gave', () => {
    const { win, top } = fakeWindow({ externalApp: {} });
    openHaEmbeddedPage('addons', vi.fn(), { win, path: '/hassio/dashboard' });
    expect(top.location.assign).toHaveBeenCalledWith('/hassio/dashboard');
  });
});
