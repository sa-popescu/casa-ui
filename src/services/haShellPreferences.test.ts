import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyHaSidebarMode,
  buildHaCoreUserDataWithDefaultPanel,
  buildHaCoreUserDataWriteMessage,
  isHaFrontendCoreUserData,
  parseHaSidebarMode,
  readDefaultPanelFromCoreResponse,
  readHaSidebarMode,
  resolveCasaUiPanelPath,
  resolveHaShellAccess,
  serializeHaSidebarMode,
  HA_SIDEBAR_STORAGE_KEY,
} from './haShellPreferences';

/**
 * The tests below stand in for the two things that cannot be exercised in a
 * browser here: an iframe whose parent is reachable, and one whose parent is
 * not. `window.parent` is configurable in jsdom, which is enough to fake both.
 */
function setParentWindow(parent: unknown) {
  Object.defineProperty(window, 'parent', {
    value: parent,
    configurable: true,
    writable: true,
  });
}

function restoreTopLevelWindow() {
  setParentWindow(window);
}

describe('sidebar mode decoding', () => {
  it('reads the JSON-encoded values the Home Assistant frontend writes', () => {
    expect(parseHaSidebarMode('"docked"')).toBe('docked');
    expect(parseHaSidebarMode('"auto"')).toBe('auto');
    expect(parseHaSidebarMode('"always_hidden"')).toBe('always_hidden');
  });

  it('coerces the legacy boolean form the frontend still accepts', () => {
    expect(parseHaSidebarMode('true')).toBe('docked');
    expect(parseHaSidebarMode('false')).toBe('auto');
  });

  it('treats a missing or corrupt value as unset rather than throwing', () => {
    expect(parseHaSidebarMode(null)).toBeNull();
    expect(parseHaSidebarMode('not json')).toBeNull();
    expect(parseHaSidebarMode('"collapsed"')).toBeNull();
  });

  it('round-trips through the encoding the frontend expects', () => {
    expect(serializeHaSidebarMode('always_hidden')).toBe('"always_hidden"');
    expect(parseHaSidebarMode(serializeHaSidebarMode('docked'))).toBe('docked');
  });
});

describe('host reachability', () => {
  afterEach(() => {
    restoreTopLevelWindow();
  });

  it('reports not_embedded when the app is the top-level document', () => {
    restoreTopLevelWindow();
    const access = resolveHaShellAccess();
    expect(access.available).toBe(false);
    expect(access.reason).toBe('not_embedded');
  });

  it('reports cross_origin instead of throwing when the parent denies access', () => {
    const hostileParent = {
      get document(): Document {
        throw new DOMException('Blocked a frame from accessing a cross-origin frame.');
      },
    };
    setParentWindow(hostileParent);

    const access = resolveHaShellAccess();
    expect(access.available).toBe(false);
    expect(access.reason).toBe('cross_origin');
    expect(access.hostDocument).toBeNull();
  });

  it('degrades the sidebar read to unavailable when the parent is unreachable', () => {
    restoreTopLevelWindow();
    const read = readHaSidebarMode();
    expect(read.available).toBe(false);
    expect(read.reason).toBe('not_embedded');
    expect(read.mode).toBeNull();
  });

  it('refuses to write the sidebar mode when the parent is unreachable', () => {
    restoreTopLevelWindow();
    const write = applyHaSidebarMode('always_hidden');
    expect(write.applied).toBe(false);
    expect(write.reason).toBe('not_embedded');
  });

  it('falls back to the integration panel path when the host is unreachable', () => {
    restoreTopLevelWindow();
    expect(resolveCasaUiPanelPath()).toBe('casaui');
  });
});

describe('driving the Home Assistant shell', () => {
  let shell: HTMLElement;

  beforeEach(() => {
    shell = document.createElement('home-assistant');
    document.body.appendChild(shell);
    // A reachable parent whose document is this one, which is what a
    // same-origin panel iframe looks like from the inside.
    setParentWindow({
      document,
      location: { pathname: '/casaui/settings/panel' },
      CustomEvent: window.CustomEvent,
      parent: undefined,
    });
    window.localStorage.clear();
  });

  afterEach(() => {
    shell.remove();
    restoreTopLevelWindow();
    window.localStorage.clear();
  });

  it('dispatches hass-dock-sidebar so the shell repaints without a reload', () => {
    const received: unknown[] = [];
    shell.addEventListener('hass-dock-sidebar', (event) => {
      received.push((event as CustomEvent).detail);
    });

    const write = applyHaSidebarMode('always_hidden');

    expect(write.applied).toBe(true);
    expect(write.requiresReload).toBe(false);
    expect(received).toEqual([{ dock: 'always_hidden' }]);
  });

  it('leaves persistence to the shell handler rather than writing storage itself', () => {
    applyHaSidebarMode('always_hidden');
    // The real shell persists on the event; this fake one does not, which is
    // exactly what proves the service did not write behind its back.
    expect(window.localStorage.getItem(HA_SIDEBAR_STORAGE_KEY)).toBeNull();
  });

  it('falls back to storage and asks for a reload when no shell element exists', () => {
    shell.remove();

    const write = applyHaSidebarMode('always_hidden');

    expect(write.applied).toBe(true);
    expect(write.requiresReload).toBe(true);
    expect(window.localStorage.getItem(HA_SIDEBAR_STORAGE_KEY)).toBe('"always_hidden"');
  });

  it('reads the mode the shell stored, and falls back to the frontend default', () => {
    expect(readHaSidebarMode()).toMatchObject({
      available: true,
      mode: 'docked',
      isStored: false,
    });

    window.localStorage.setItem(HA_SIDEBAR_STORAGE_KEY, '"always_hidden"');
    expect(readHaSidebarMode()).toMatchObject({
      available: true,
      mode: 'always_hidden',
      isStored: true,
    });
  });

  it('derives the panel path from the host location', () => {
    expect(resolveCasaUiPanelPath()).toBe('casaui');
  });

  it('survives storage that throws on the accessor itself', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Access to storage is not allowed from this context.');
      },
    });

    try {
      const read = readHaSidebarMode();
      expect(read.available).toBe(false);
      expect(read.reason).toBe('storage_blocked');
    } finally {
      if (descriptor) {
        Object.defineProperty(window, 'localStorage', descriptor);
      }
    }
  });
});

describe('core user-data merging', () => {
  it('keeps every sibling field when setting the default panel', () => {
    const merged = buildHaCoreUserDataWithDefaultPanel(
      { showAdvanced: true, dashboard_favorite_card_types: ['tile'] },
      'casaui',
    );
    expect(merged).toEqual({
      showAdvanced: true,
      dashboard_favorite_card_types: ['tile'],
      default_panel: 'casaui',
    });
  });

  it('omits the field entirely when clearing, the way the profile page does', () => {
    const merged = buildHaCoreUserDataWithDefaultPanel(
      { showAdvanced: true, default_panel: 'casaui' },
      null,
    );
    expect(merged).toEqual({ showAdvanced: true });
    expect('default_panel' in merged).toBe(false);
  });

  it('starts from an empty object when the user has no frontend preferences yet', () => {
    expect(buildHaCoreUserDataWithDefaultPanel(undefined, 'casaui')).toEqual({
      default_panel: 'casaui',
    });
  });

  it('reads the stored panel out of the frontend/get_user_data envelope', () => {
    expect(
      readDefaultPanelFromCoreResponse({ value: { showAdvanced: true, default_panel: 'casaui' } }),
    ).toEqual({
      core: { showAdvanced: true, default_panel: 'casaui' },
      defaultPanel: 'casaui',
    });
  });

  it('treats a missing or malformed stored panel as no preference', () => {
    expect(readDefaultPanelFromCoreResponse({ value: {} }).defaultPanel).toBeNull();
    expect(readDefaultPanelFromCoreResponse(null).defaultPanel).toBeNull();
    expect(
      readDefaultPanelFromCoreResponse({ value: { default_panel: 42 } }).defaultPanel,
    ).toBeNull();
  });

  it('builds a write message addressed at the core key only', () => {
    expect(buildHaCoreUserDataWriteMessage({ default_panel: 'casaui' })).toEqual({
      type: 'frontend/set_user_data',
      key: 'core',
      value: { default_panel: 'casaui' },
    });
  });
});

describe('core user-data validator', () => {
  it('accepts the shapes the app actually writes', () => {
    expect(isHaFrontendCoreUserData({ default_panel: 'casaui' })).toBe(true);
    expect(isHaFrontendCoreUserData({ showAdvanced: true, default_panel: 'lovelace' })).toBe(true);
    // Clearing the preference leaves the field out.
    expect(isHaFrontendCoreUserData({ showAdvanced: true })).toBe(true);
    expect(isHaFrontendCoreUserData({})).toBe(true);
  });

  it('refuses a default panel that is not a panel url_path', () => {
    expect(isHaFrontendCoreUserData({ default_panel: '../../etc/passwd' })).toBe(false);
    expect(isHaFrontendCoreUserData({ default_panel: 'a b' })).toBe(false);
    expect(isHaFrontendCoreUserData({ default_panel: 42 })).toBe(false);
    expect(isHaFrontendCoreUserData({ default_panel: { url: 'casaui' } })).toBe(false);
    expect(isHaFrontendCoreUserData({ default_panel: 'x'.repeat(65) })).toBe(false);
  });

  it('refuses anything that is not a plain object', () => {
    expect(isHaFrontendCoreUserData(null)).toBe(false);
    expect(isHaFrontendCoreUserData(undefined)).toBe(false);
    expect(isHaFrontendCoreUserData('core')).toBe(false);
    expect(isHaFrontendCoreUserData([{ default_panel: 'casaui' }])).toBe(false);
  });

  it('refuses field names that do not look like frontend preference fields', () => {
    expect(isHaFrontendCoreUserData({ 'default panel': 'casaui' })).toBe(false);
    expect(isHaFrontendCoreUserData({ 'a.b': 1 })).toBe(false);
  });

  it('bounds the object so a bug cannot stuff the user store', () => {
    const wide: Record<string, unknown> = {};
    for (let index = 0; index < 40; index += 1) {
      wide[`field_${index}`] = index;
    }
    expect(isHaFrontendCoreUserData(wide)).toBe(false);

    expect(isHaFrontendCoreUserData({ payload: 'x'.repeat(9000) })).toBe(false);
  });

  it('refuses a value that cannot be serialized at all', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(isHaFrontendCoreUserData(circular)).toBe(false);
  });
});

describe('console noise', () => {
  it('does not throw when the host is unreachable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      restoreTopLevelWindow();
      expect(() => readHaSidebarMode()).not.toThrow();
      expect(() => applyHaSidebarMode('auto')).not.toThrow();
      expect(() => resolveCasaUiPanelPath()).not.toThrow();
    } finally {
      warn.mockRestore();
    }
  });
});
