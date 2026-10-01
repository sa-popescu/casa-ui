import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationProvider, useNotifications } from '../../context/NotificationProvider';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import {
  isHomeAttentionItemSuppressed,
  setHomeAttentionSuppressions,
  useHomeAttentionSuppressions,
} from '../../components/homeAttention/homeAttentionSuppressions';
import { at } from '../../test/must';
import { ActivityInbox, type AttentionDismissalScope } from './ActivityInbox';

const window1: HomeAttentionItem = {
  id: 'opening:binary_sensor.kitchen_window',
  severity: 'warning',
  category: 'opening',
  title: 'Kitchen window open',
  description: 'Opening detected.',
  entityId: 'binary_sensor.kitchen_window',
};
const battery: HomeAttentionItem = {
  id: 'battery:sensor.door_battery',
  severity: 'info',
  category: 'battery',
  title: 'Door battery',
  description: 'Battery level is 12%.',
  entityId: 'sensor.door_battery',
};
const leak: HomeAttentionItem = {
  id: 'safety:binary_sensor.leak',
  severity: 'critical',
  category: 'safety',
  title: 'Possible leak detected',
  description: 'Needs immediate attention.',
  entityId: 'binary_sensor.leak',
};

// Wires the inbox the way the app does: Ignore and Snooze write to the
// dismissals store and the list shows only what is not dismissed.
function Harness({
  items,
  scope,
  onOpenItem = () => undefined,
}: {
  items: HomeAttentionItem[];
  scope?: AttentionDismissalScope;
  onOpenItem?: (item: HomeAttentionItem) => void;
}) {
  const { suppressions, suppressItem, suppressItems } = useHomeAttentionSuppressions();
  const visible = items.filter((item) => !isHomeAttentionItemSuppressed(item, suppressions));
  return (
    <ActivityInbox
      open
      onClose={() => undefined}
      attention={{
        items: visible,
        now: Date.now(),
        onOpenItem,
        onSnooze: (item) => suppressItem(item, 'snooze', Date.now() + 60 * 60_000),
        onIgnore: (item) => suppressItem(item, 'until_change'),
        onIgnoreAll: () => suppressItems(visible, 'until_change'),
        dismissalScope: scope,
      }}
      feed={{ isConnected: false }}
    />
  );
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider>
    <NotificationProvider>{children}</NotificationProvider>
  </I18nProvider>
);

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  setHomeAttentionSuppressions([]);
});
afterEach(cleanup);

describe('ActivityInbox undo', () => {
  it('takes back a single Ignore', () => {
    render(<Harness items={[window1, battery]} />, { wrapper });

    fireEvent.click(at(screen.getAllByRole('button', { name: 'Ignore' }), 0));

    expect(screen.queryByText('Kitchen window open')).toBeNull();
    // The NotificationProvider has a status region of its own, hence closest().
    expect(screen.getByText('Alert ignored: Kitchen window open').closest('[role="status"]')).not.toBeNull();
    const undo = screen.getByRole('button', { name: 'Undo' });
    // The pressed button left with its alert; focus waits on Undo instead.
    expect(document.activeElement).toBe(undo);

    fireEvent.click(undo);

    expect(screen.getByText('Kitchen window open')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('takes back Ignore all without touching critical alerts', () => {
    render(<Harness items={[window1, battery, leak]} />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: 'Ignore all' }));

    expect(screen.queryByText('Kitchen window open')).toBeNull();
    expect(screen.queryByText('Door battery')).toBeNull();
    expect(screen.getByText('Possible leak detected')).toBeTruthy();
    expect(screen.getByText('2 alerts ignored').closest('[role="status"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(screen.getByText('Kitchen window open')).toBeTruthy();
    expect(screen.getByText('Door battery')).toBeTruthy();
  });

  it('takes back a Snooze, and focus returns to the alert', () => {
    render(<Harness items={[window1, battery]} />, { wrapper });

    fireEvent.click(at(screen.getAllByRole('button', { name: 'Snooze' }), 0));
    fireEvent.click(screen.getByRole('button', { name: 'In 1 hour' }));

    expect(screen.queryByText('Kitchen window open')).toBeNull();
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo.closest('[role="status"]')?.textContent).toContain('Snoozed: Kitchen window open');
    expect(document.activeElement).toBe(undo);

    fireEvent.click(undo);
    expect(screen.getByText('Kitchen window open')).toBeTruthy();
    const row = screen.getByText('Kitchen window open').closest('li') as HTMLElement;
    expect(row.contains(document.activeElement)).toBe(true);
  });
});

describe('ActivityInbox tabs', () => {
  it('switches Attention and History as tabs, with the arrow keys', () => {
    render(<Harness items={[window1]} />, { wrapper });

    const attention = screen.getByRole('tab', { name: 'Attention · 1' });
    expect(screen.getByRole('tablist', { name: 'Activity' })).toBeTruthy();
    expect(attention.getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByRole('tabpanel')).getByText('Kitchen window open')).toBeTruthy();

    fireEvent.keyDown(attention, { key: 'ArrowRight' });
    const history = screen.getByRole('tab', { name: 'History' });
    expect(history.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(history);
    expect(screen.getByRole('tabpanel', { name: 'History' })).toBeTruthy();
    expect(screen.queryByText('Kitchen window open')).toBeNull();
  });
});

describe('ActivityInbox items', () => {
  it('offers Open for an item that names only its device', () => {
    const offline: HomeAttentionItem = {
      id: 'availability:device.router',
      severity: 'warning',
      category: 'availability',
      title: 'Router offline',
      description: 'Not responding.',
      deviceId: 'router',
    };
    const loose: HomeAttentionItem = { ...offline, id: 'configuration:loose', title: 'Loose item', deviceId: undefined };
    const onOpenItem = vi.fn();
    render(<Harness items={[offline, loose]} onOpenItem={onOpenItem} />, { wrapper });

    const openButtons = screen.getAllByRole('button', { name: 'Open' });
    expect(openButtons).toHaveLength(1);
    // Described by the alert it belongs to.
    expect(at(openButtons, 0).getAttribute('aria-describedby')).toBe(screen.getByText('Router offline').id);
    fireEvent.click(at(openButtons, 0));
    expect(onOpenItem).toHaveBeenCalledWith(offline);
  });

  it('says whether an Ignore reaches the household or only this device', () => {
    const { unmount } = render(<Harness items={[window1, battery]} scope="household" />, { wrapper });
    expect(screen.getByText('Ignore and Snooze apply to everyone at home.')).toBeTruthy();
    fireEvent.click(at(screen.getAllByRole('button', { name: 'Ignore' }), 0));
    expect(screen.getByRole('button', { name: 'Undo' }).closest('[role="status"]')?.textContent).toContain('Hidden for everyone at home.');
    unmount();
    setHomeAttentionSuppressions([]);

    render(<Harness items={[window1, battery]} scope="device" />, { wrapper });
    expect(screen.getByText(/apply to this device only/)).toBeTruthy();
    fireEvent.click(at(screen.getAllByRole('button', { name: 'Ignore' }), 0));
    expect(screen.getByRole('button', { name: 'Undo' }).closest('[role="status"]')?.textContent).toContain('Hidden on this device only.');
  });
});

describe('ActivityInbox notifications', () => {
  // Only the notifications this observer reports on screen count as seen.
  let visibleMessages = new Set<string>();

  class TestIntersectionObserver {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe(target: Element) {
      const intersecting = [...visibleMessages].some((message) => target.textContent?.includes(message));
      this.callback([{ target, isIntersecting: intersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    unobserve() {}
    disconnect() {}
  }

  function Seed({ messages }: { messages: string[] }) {
    const { addNotification } = useNotifications();
    const [seeded, setSeeded] = useState(false);
    useEffect(() => {
      if (seeded) return;
      messages.forEach((message) => addNotification('info', message));
      setSeeded(true);
    }, [addNotification, messages, seeded]);
    return null;
  }

  function Unread() {
    const { unreadCount } = useNotifications();
    return <output aria-label="Unread">{unreadCount}</output>;
  }

  function Inbox() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen(false)}>Close inbox</button>
        <ActivityInbox
          open={open}
          onClose={() => setOpen(false)}
          attention={{ items: [], now: Date.now(), onOpenItem: vi.fn(), onSnooze: vi.fn(), onIgnore: vi.fn(), onIgnoreAll: vi.fn() }}
          feed={{ isConnected: false }}
        />
      </>
    );
  }

  beforeEach(() => {
    visibleMessages = new Set();
    vi.stubGlobal('IntersectionObserver', TestIntersectionObserver);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('marks read on close only what was on screen, not everything on opening', () => {
    visibleMessages = new Set(['Backup finished']);
    render(
      <>
        <Seed messages={['Backup finished', 'Update available']} />
        <Unread />
        <Inbox />
      </>,
      { wrapper },
    );

    expect(screen.getByText('Backup finished')).toBeTruthy();
    // Opening the inbox reads nothing yet: the new ones keep standing out.
    expect(screen.getByLabelText('Unread').textContent).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Close inbox' }));
    expect(screen.getByLabelText('Unread').textContent).toBe('1');
  });
});

describe('Activity inbox: an item about the whole house', () => {
  it('offers Open for an item that names a page instead of an entity', () => {
    const houseHealth: HomeAttentionItem = {
      id: 'availability:house-health:0a1b2c3d',
      severity: 'warning',
      category: 'availability',
      title: 'House health: 3 things need attention',
      description: '1 serious problem',
      route: '/settings/health',
    };
    const onOpenItem = vi.fn();
    render(<Harness items={[houseHealth]} onOpenItem={onOpenItem} />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenItem).toHaveBeenCalledWith(houseHealth);
  });
});
