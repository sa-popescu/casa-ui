import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { NotificationDetailSheet, parseNotificationItem } from './NotificationDetailSheet';

const ITEM = {
  id: '0123456789abcdef',
  at: '2026-12-02T16:00:00+00:00',
  event: 'notify',
  rule_kind: null,
  title: 'Ușa de la intrare',
  message: 'A rămas deschisă de 10 minute.',
  subtitle: 'Securitate',
  page: 'securitate',
  entity_id: 'binary_sensor.front_door',
  entity_name: 'Ușa de la intrare',
  recipients: ['Andrei'],
  buttons: [{ action_id: 'CASAUI_door_ACK_00ff', title: 'Am văzut' }],
};

function renderSheet(callApi: ReturnType<typeof vi.fn>, handlers: Partial<Record<'onOpenEntity' | 'onOpenPage' | 'onClose', () => void>> = {}) {
  return render(
    <I18nProvider>
      <NotificationDetailSheet
        notificationId="0123456789abcdef"
        callApi={callApi as never}
        connected
        onClose={handlers.onClose ?? vi.fn()}
        onOpenEntity={handlers.onOpenEntity ?? vi.fn()}
        onOpenPage={handlers.onOpenPage ?? vi.fn()}
      />
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("a notification's own page", () => {
  it('shows what it said, to whom, and what it is about', async () => {
    const callApi = vi.fn().mockResolvedValue(ITEM);
    const onOpenEntity = vi.fn();
    const onOpenPage = vi.fn();
    renderSheet(callApi, { onOpenEntity, onOpenPage });

    expect(await screen.findByText('A rămas deschisă de 10 minute.')).toBeTruthy();
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/notifications/item', notification_id: '0123456789abcdef' }, { reportError: false });
    expect(screen.getByText('Securitate')).toBeTruthy();
    expect(screen.getByText('Andrei')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open Ușa de la intrare' }));
    expect(onOpenEntity).toHaveBeenCalledWith('binary_sensor.front_door');
    fireEvent.click(screen.getByRole('button', { name: 'Go to page' }));
    expect(onOpenPage).toHaveBeenCalledWith('securitate');
  });

  it('presses a button once and says what happened', async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'casaui/notifications/act' ? { outcome: 'acknowledged' } : ITEM,
    );
    renderSheet(callApi as never);

    fireEvent.click(await screen.findByRole('button', { name: 'Am văzut' }));
    expect(await screen.findByText('Marked as seen.')).toBeTruthy();
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/notifications/act', action_id: 'CASAUI_door_ACK_00ff' }, { reportError: false });
    expect(screen.queryByRole('button', { name: 'Am văzut' })).toBeNull();
  });

  it('says so when the notification is gone or not theirs', async () => {
    renderSheet(vi.fn().mockResolvedValue(null));
    expect(await screen.findByText(/no longer available/)).toBeTruthy();
  });

  it('reads only what it understands', () => {
    expect(parseNotificationItem({ id: '' })).toBeNull();
    expect(parseNotificationItem({ ...ITEM, buttons: [{ action_id: 1 }], recipients: ['A', 2] })).toMatchObject({
      buttons: [],
      recipients: ['A'],
    });
  });
});
