import { describe, expect, it } from 'vitest';
import {
  APPLICATION_ROUTE_REGISTRY,
  resolveApplicationRoutePath,
  sanitizeSidebarQuickPaths,
} from './applicationRoutes';

describe('application route registry', () => {
  it('restores canonical paths while preserving safe presentation customizations', () => {
    expect(
      sanitizeSidebarQuickPaths([
        {
          id: 'home',
          label: 'La mia casa',
          path: 'https://example.com/phishing',
          icon: 'climate',
        },
      ]),
    ).toEqual([
      {
        id: 'home',
        label: 'La mia casa',
        path: '/home',
        icon: 'climate',
      },
    ]);
  });

  it('drops unknown and duplicate destinations', () => {
    expect(
      sanitizeSidebarQuickPaths([
        { id: 'home', label: 'Casa', path: '/admin', icon: 'home' },
        { id: 'home', label: 'Duplicata', path: '/security', icon: 'security' },
        { id: 'unknown', label: 'Esterna', path: 'javascript:alert(1)', icon: 'help' },
        { id: 'unknown-security', label: 'Protezione', path: '/security', icon: 'security' },
      ]),
    ).toEqual([
      { id: 'home', label: 'Casa', path: '/home', icon: 'home' },
      { id: 'security', label: 'Protezione', path: '/security', icon: 'security' },
    ]);
  });

  // The aliases of releases before 1.0 (/example, /automation, the id
  // "dashboard") are not read since 1.10: such an entry counts as unknown.
  it('drops an entry under a path or id of releases before 1.0', () => {
    expect(
      sanitizeSidebarQuickPaths([
        { id: 'dashboard', label: 'Dashboard', path: '/example', icon: 'dashboard' },
        { id: 'custom', label: 'Automazioni', path: '/automation', icon: 'automation' },
        { id: 'rooms', label: 'Stanze', path: '/rooms', icon: 'rooms' },
      ]),
    ).toEqual([{ id: 'rooms', label: 'Stanze', path: '/rooms', icon: 'rooms' }]);
    expect(sanitizeSidebarQuickPaths([{ id: 'dashboard', label: 'Dashboard', path: '/example', icon: 'home' }])).toEqual(
      APPLICATION_ROUTE_REGISTRY.map((route) => ({ ...route })),
    );
  });

  it('allows only registered destinations at the navigation boundary', () => {
    expect(resolveApplicationRoutePath('bottom-home', '/home')).toBe('/home');
    expect(resolveApplicationRoutePath('home', '/rooms')).toBe('/rooms');
    expect(resolveApplicationRoutePath('home', 'https://example.com')).toBe('/home');
    expect(resolveApplicationRoutePath('custom', '/admin')).toBeNull();
    expect(resolveApplicationRoutePath('custom', 'https://example.com')).toBeNull();
    expect(resolveApplicationRoutePath('custom', 'javascript:alert(1)')).toBeNull();
  });
});
