import { describe, expect, it } from 'vitest';
import type { DeviceCommandStatus } from '../../hooks/useDeviceCommandCoordinator';
import { at } from '../../test/must';
import {
  commandToastDraft,
  commandToastOutcome,
  connectionBackDraft,
  connectionLostDraft,
  isConnectionLoss,
  isFreshCommandStatus,
} from './commandToastModel';
import {
  EMPTY_TOAST_QUEUE,
  TOAST_DEDUPE_MS,
  TOAST_MAX_QUEUED,
  TOAST_MAX_VISIBLE,
  dismissToast,
  dismissToastGroup,
  enqueueToast,
  visibleToasts,
  type ToastDraft,
} from './toastQueue';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

function draft(dedupeKey: string, extra: Partial<ToastDraft> = {}): ToastDraft {
  return { tone: 'failure', title: dedupeKey, dedupeKey, ...extra };
}

function status(overrides: Partial<DeviceCommandStatus>): DeviceCommandStatus {
  return {
    key: 'light.turn_on:light.kitchen',
    entityId: 'light.kitchen',
    domain: 'light',
    service: 'turn_on',
    phase: 'rollback',
    startedAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe('toast queue', () => {
  it('shows at most two toasts and keeps the rest waiting in order', () => {
    let state = EMPTY_TOAST_QUEUE;
    state = enqueueToast(state, draft('a'), 0);
    state = enqueueToast(state, draft('b'), 1);
    state = enqueueToast(state, draft('c'), 2);

    expect(visibleToasts(state).map((item) => item.title)).toEqual(['a', 'b']);
    state = dismissToast(state, at(visibleToasts(state), 0).id);
    expect(visibleToasts(state).map((item) => item.title)).toEqual(['b', 'c']);
    expect(TOAST_MAX_VISIBLE).toBe(2);
  });

  it('drops a repeat of the same key within the dedupe window, not after it', () => {
    let state = enqueueToast(EMPTY_TOAST_QUEUE, draft('light.kitchen|unconfirmed'), 0);
    const first = at(state.items, 0);
    state = dismissToast(state, first.id);

    state = enqueueToast(state, draft('light.kitchen|unconfirmed'), TOAST_DEDUPE_MS - 1);
    expect(state.items).toHaveLength(0);

    state = enqueueToast(state, draft('light.kitchen|unconfirmed'), TOAST_DEDUPE_MS + 10);
    expect(state.items).toHaveLength(1);
    // A different outcome for the same device is news.
    state = enqueueToast(state, draft('light.kitchen|confirmed_late'), TOAST_DEDUPE_MS + 20);
    expect(state.items).toHaveLength(2);
  });

  it('lets a toast replace the earlier one of its group', () => {
    let state = enqueueToast(EMPTY_TOAST_QUEUE, draft('ha|lost', { group: 'ha' }), 0);
    state = enqueueToast(state, draft('other'), 1);
    state = enqueueToast(state, draft('ha|back', { group: 'ha', tone: 'success' }), 2);

    expect(state.items.map((item) => item.title)).toEqual(['other', 'ha|back']);
    expect(dismissToastGroup(state, 'ha').items.map((item) => item.title)).toEqual(['other']);
  });

  it('drops the oldest waiting toast when too many pile up', () => {
    let state = EMPTY_TOAST_QUEUE;
    for (let index = 0; index < TOAST_MAX_QUEUED + 2; index += 1) {
      state = enqueueToast(state, draft(`t${index}`), index);
    }
    expect(state.items).toHaveLength(TOAST_MAX_QUEUED);
    // The two on screen stay; the newest arrivals are kept.
    expect(state.items.map((item) => item.title)).toEqual(['t0', 't1', 't4', 't5']);
  });

  it('ignores dismissing a toast that is already gone', () => {
    const state = enqueueToast(EMPTY_TOAST_QUEUE, draft('a'), 0);
    expect(dismissToast(state, 'missing')).toBe(state);
  });
});

describe('command toast model', () => {
  it('toasts refusals, timeouts and late confirmations, nothing else', () => {
    expect(commandToastOutcome(status({ phase: 'error', rollbackReason: 'service_error' }))).toBe('failed');
    expect(commandToastOutcome(status({ phase: 'error', rollbackReason: 'service_rejected' }))).toBe('failed');
    expect(commandToastOutcome(status({ rollbackReason: 'confirmation_timeout' }))).toBe('unconfirmed');
    expect(commandToastOutcome(status({ phase: 'confirmed', late: true }))).toBe('confirmed_late');

    expect(commandToastOutcome(status({ phase: 'confirmed' }))).toBeNull();
    expect(commandToastOutcome(status({ phase: 'awaiting_confirmation', slow: true }))).toBeNull();
    expect(commandToastOutcome(status({ rollbackReason: 'superseded' }))).toBeNull();
    expect(commandToastOutcome(status({ rollbackReason: 'cancelled' }))).toBeNull();
    // The connection toast covers these.
    expect(commandToastOutcome(status({ phase: 'error', rollbackReason: 'connection_lost' }))).toBeNull();
  });

  it('names the device, repeats Home Assistant’s own words and keys by device and outcome', () => {
    const refused = commandToastDraft(
      status({ phase: 'error', rollbackReason: 'service_error', errorMessage: 'Entity is read only' }),
      'Kitchen',
      t,
    );
    expect(refused).toMatchObject({
      tone: 'failure',
      title: 'toast.command.failed {"name":"Kitchen"}',
      message: 'Entity is read only',
      dedupeKey: 'light.kitchen|failed',
      entityId: 'light.kitchen',
    });

    const late = commandToastDraft(status({ phase: 'confirmed', late: true }), 'Kitchen', t);
    expect(late).toMatchObject({ tone: 'success', dedupeKey: 'light.kitchen|confirmed_late' });
    expect(commandToastDraft(status({ phase: 'confirmed' }), 'Kitchen', t)).toBeNull();
  });

  it('treats old statuses as history', () => {
    expect(isFreshCommandStatus(status({ updatedAt: 10_000 }), 20_000)).toBe(true);
    expect(isFreshCommandStatus(status({ updatedAt: 10_000 }), 40_000)).toBe(false);
  });

  it('puts both connection toasts in one group and never counts a chosen disconnect as a loss', () => {
    expect(connectionLostDraft(t)).toMatchObject({ tone: 'failure', group: 'ha-connection' });
    expect(connectionBackDraft(t)).toMatchObject({ tone: 'success', group: 'ha-connection' });
    expect(isConnectionLoss('reconnecting')).toBe(true);
    expect(isConnectionLoss('offline')).toBe(true);
    expect(isConnectionLoss('disconnected_by_user')).toBe(false);
    expect(isConnectionLoss('connected')).toBe(false);
  });
});
