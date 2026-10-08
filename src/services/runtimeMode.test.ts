import { afterEach, describe, expect, it } from 'vitest';
import { APP_URL_PATH } from '../navigation/servedPaths';
import { appPath, isPanelRuntime, resolveRuntimeMode, routerBasename } from './runtimeMode';

const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');

function openAt(path: string) {
  window.history.replaceState(null, '', path);
}

function insideFrame() {
  Object.defineProperty(window, 'parent', { configurable: true, value: {} });
}

afterEach(() => {
  if (originalParent) {
    Object.defineProperty(window, 'parent', originalParent);
  }
  openAt('/');
});

describe('how Casa UI is running', () => {
  it.each(['/casaui_app', '/casaui_app/', '/casaui_app/rooms', '/casaui_app/rooms/kitchen'])(
    'is a standalone page at %s',
    (path) => {
      openAt(path);

      expect(resolveRuntimeMode()).toBe('standalone');
    },
  );

  it.each([
    '/',
    '/rooms',
    // The panel's own files, opened in a tab instead of in the panel.
    '/casaui_static/index.html',
    '/casaui_static/app.html',
    // A neighbour that only starts the same way.
    '/casaui_application',
    '/casaui_app.html',
    '/other/casaui_app/',
  ])('is an external page at %s', (path) => {
    openAt(path);

    expect(resolveRuntimeMode()).toBe('external');
  });

  it.each(['/', '/casaui_static/index.html', '/casaui_app', '/casaui_app/rooms'])(
    'is the panel inside a frame, whatever the address says (%s)',
    (path) => {
      openAt(path);
      insideFrame();

      expect(resolveRuntimeMode()).toBe('panel');
      expect(isPanelRuntime()).toBe(true);
    },
  );

  it('answers for the page as it is now, not as it was first asked', () => {
    openAt('/casaui_app/');
    expect(resolveRuntimeMode()).toBe('standalone');

    insideFrame();
    expect(resolveRuntimeMode()).toBe('panel');
    expect(isPanelRuntime()).toBe(true);
  });

  it('is not the panel on a page of its own', () => {
    openAt('/casaui_app/');
    expect(isPanelRuntime()).toBe(false);

    openAt('/');
    expect(isPanelRuntime()).toBe(false);
  });
});

describe('the base of the router', () => {
  it('is the app path on the standalone page and the root elsewhere', () => {
    expect(routerBasename('standalone')).toBe(APP_URL_PATH);
    expect(routerBasename('panel')).toBe('/');
    expect(routerBasename('external')).toBe('/');
  });

  it('follows the page when no mode is given', () => {
    openAt('/casaui_app/rooms');
    expect(routerBasename()).toBe(APP_URL_PATH);

    openAt('/rooms');
    expect(routerBasename()).toBe('/');
  });
});

describe('an in-app path as the address bar has it', () => {
  it('sits under the app path on the standalone page', () => {
    expect(appPath('/rooms', 'standalone')).toBe('/casaui_app/rooms');
    expect(appPath('/', 'standalone')).toBe('/casaui_app/');
    expect(appPath('rooms', 'standalone')).toBe('/casaui_app/rooms');
  });

  it('is left as it is in the panel and on an external page', () => {
    expect(appPath('/rooms', 'panel')).toBe('/rooms');
    expect(appPath('/rooms', 'external')).toBe('/rooms');
    expect(appPath('rooms', 'external')).toBe('/rooms');
  });
});
