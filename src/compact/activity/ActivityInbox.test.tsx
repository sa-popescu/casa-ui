import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotificationProvider } from '../../context/NotificationProvider';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import {
  isHomeAttentionItemSuppressed,
  setHomeAttentionSuppressions,
  useHomeAttentionSuppressions,
} from '../../components/homeAttention/homeAttentionSuppressions';
import { ActivityInbox } from './ActivityInbox';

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

// Wires the inbox the way the app does: Ignore writes to the dismissals store
// and the list shows only what is not dismissed.
function Harness({ items }: { items: HomeAttentionItem[] }) {
  const { suppressions, suppressItem, suppressItems } = useHomeAttentionSuppressions();
  const visible = items.filter((item) => !isHomeAttentionItemSuppressed(item, suppressions));
  return (
    <ActivityInbox
      open
      onClose={() => undefined}
      attention={{
        items: visible,
        now: Date.now(),
        onOpenItem: () => undefined,
        onSnooze: () => undefined,
        onIgnore: (item) => suppressItem(item, 'until_change'),
        onIgnoreAll: () => suppressItems(visible, 'until_change'),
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

    fireEvent.click(screen.getAllByRole('button', { name: 'Ignore' })[0]);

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
});
