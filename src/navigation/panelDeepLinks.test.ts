import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  PANEL_DEEP_LINK_PAGES,
  deliverPanelDeepLink,
  resolvePanelDeepLink,
  subscribePanelDeepLinks,
} from './panelDeepLinks';

function readProjectFile(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

describe('panel deep links', () => {
  it('opens the page a notification names', () => {
    expect(resolvePanelDeepLink('/ebloc')).toEqual({ kind: 'route', route: '/consumi' });
    expect(resolvePanelDeepLink('/activitate')).toEqual({ kind: 'activity' });
    expect(resolvePanelDeepLink('/notificari')).toEqual({ kind: 'route', route: '/settings/notifications' });
  });

  it('ignores what it does not know', () => {
    expect(resolvePanelDeepLink('')).toBeNull();
    expect(resolvePanelDeepLink('/toString')).toBeNull();
    expect(resolvePanelDeepLink('/__proto__')).toBeNull();
    expect(resolvePanelDeepLink('/bebe')).toBeNull();
    expect(resolvePanelDeepLink(undefined)).toBeNull();
  });

  it('knows the same pages as casaui.notify', () => {
    const engine = readProjectFile('custom_components/casaui/notification_engine.py');
    const block = engine.match(/NOTIFY_PAGES = frozenset\(\s*\{([^}]*)\}/)?.[1] ?? '';
    const pythonPages = [...block.matchAll(/"([a-z]+)"/g)].map((match) => match[1]);
    expect([...pythonPages].sort()).toEqual([...PANEL_DEEP_LINK_PAGES].sort());
    const services = readProjectFile('custom_components/casaui/services.yaml');
    for (const page of PANEL_DEEP_LINK_PAGES) expect(services).toContain(`            - ${page}\n`);
  });

  it('keeps a link that arrives before the board listens, the latest only', () => {
    deliverPanelDeepLink({ kind: 'route', route: '/home' });
    deliverPanelDeepLink({ kind: 'activity' });
    const listener = vi.fn();
    const unsubscribe = subscribePanelDeepLinks(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ kind: 'activity' });

    deliverPanelDeepLink({ kind: 'route', route: '/consumi' });
    expect(listener).toHaveBeenLastCalledWith({ kind: 'route', route: '/consumi' });
    unsubscribe();

    // Nobody listens any more: it waits again, and is handed over once.
    deliverPanelDeepLink({ kind: 'route', route: '/media' });
    const next = vi.fn();
    subscribePanelDeepLinks(next)();
    subscribePanelDeepLinks(next)();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
