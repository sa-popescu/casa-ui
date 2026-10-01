// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Activity, Home, PencilLine, Shield } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { CompactTabBar, type CompactNavItem } from './CompactNavigation';
import { PageActivityButton, ShellActivityProvider, formatBadgeCount } from './ShellActivity';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

function renderTabBar(tabs: CompactNavItem[], moreItems: CompactNavItem[] = []) {
  renderLocalized(
    <CompactTabBar
      navLabel="Main navigation"
      tabs={tabs}
      more={{ label: 'More', sheetTitle: 'More', closeLabel: 'Close', items: moreItems }}
    />,
  );
}

describe('CompactTabBar', () => {
  it('shows a count on a tab and says it to screen readers', () => {
    renderTabBar([{ id: 'security', label: 'Security', icon: Shield, badge: 3, onSelect: vi.fn() }]);
    const tab = screen.getByRole('button', { name: /^Security.*3 to look at$/ });
    expect(tab.querySelector('.cx-tab__badge')?.textContent).toBe('3');
    expect(tab.querySelector('.cx-tab__badge')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('counts what waits behind More on the More tab', () => {
    renderTabBar(
      [{ id: 'home', label: 'Home', icon: Home, onSelect: vi.fn() }],
      [{ id: 'activity', label: 'Activity', icon: Activity, badge: 120, onSelect: vi.fn() }],
    );
    const more = screen.getByRole('button', { name: /^More.*120 to look at$/ });
    expect(more.querySelector('.cx-tab__badge')?.textContent).toBe('99+');

    fireEvent.click(more);
    expect(screen.getByRole('button', { name: /^Activity.*120 to look at$/ })).toBeTruthy();
  });

  it('honours disabled and pressed', () => {
    const onEdit = vi.fn();
    renderTabBar([
      { id: 'edit', label: 'Edit', icon: PencilLine, pressed: true, onSelect: onEdit },
      { id: 'home', label: 'Home', icon: Home, disabled: true, onSelect: vi.fn() },
    ]);
    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit.getAttribute('aria-pressed')).toBe('true');
    const home = screen.getByRole('button', { name: 'Home' }) as HTMLButtonElement;
    expect(home.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'More' }).hasAttribute('aria-pressed')).toBe(false);
  });
});

describe('PageActivityButton', () => {
  it('puts the Activity bell in a phone page header', () => {
    const onOpen = vi.fn();
    renderLocalized(
      <ShellActivityProvider value={{ count: 2, onOpen, inPageHeaders: true }}>
        <PageActivityButton />
      </ShellActivityProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open activity, 2 to look at' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws nothing on larger screens or outside the shell', () => {
    renderLocalized(
      <>
        <ShellActivityProvider value={{ count: 2, onOpen: vi.fn(), inPageHeaders: false }}>
          <PageActivityButton />
        </ShellActivityProvider>
        <PageActivityButton />
      </>,
    );
    expect(screen.queryByTestId('activity-bell')).toBeNull();
  });

  it('names the bell without a count when there is nothing to look at', () => {
    renderLocalized(
      <ShellActivityProvider value={{ count: 0, onOpen: vi.fn(), inPageHeaders: true }}>
        <PageActivityButton />
      </ShellActivityProvider>,
    );
    expect(screen.getByRole('button', { name: 'Activity' }).textContent).toBe('');
  });

  it('caps the visible number', () => {
    expect(formatBadgeCount(7)).toBe('7');
    expect(formatBadgeCount(100)).toBe('99+');
  });
});
