import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceCommandStatus } from '../../hooks/useDeviceCommandCoordinator';
import type { HaConnectionStatus } from '../../services/haConnectionState';
import { at, must } from '../../test/must';
import type { HaEntityStateMap } from '../../types/ha';
import { CommandToasts, ToastViewport } from './CommandToasts';
import { CONNECTION_LOST_GRACE_MS } from './commandToastModel';
import { TOAST_DURATION_MS, type ToastItem } from './toastQueue';

const ENTITIES: HaEntityStateMap = {
  'light.kitchen': { state: 'off', rawAttributes: { friendly_name: 'Kitchen' } },
};

function toast(overrides: Partial<ToastItem> = {}): ToastItem {
  return {
    id: 'toast-1',
    tone: 'failure',
    title: 'Kitchen did not confirm',
    message: 'Check the device.',
    dedupeKey: 'light.kitchen|unconfirmed',
    entityId: 'light.kitchen',
    createdAt: 0,
    ...overrides,
  };
}

function timedOut(updatedAt: number): Record<string, DeviceCommandStatus> {
  return {
    'light-toggle': {
      key: 'light-toggle',
      entityId: 'light.kitchen',
      domain: 'light',
      service: 'turn_on',
      phase: 'rollback',
      rollbackReason: 'confirmation_timeout',
      startedAt: updatedAt - 1000,
      updatedAt,
    },
  };
}

function renderLayer(initial: { statuses?: Record<string, DeviceCommandStatus>; haStatus?: HaConnectionStatus } = {}) {
  const onOpenEntity = vi.fn();
  const props = {
    statuses: initial.statuses ?? {},
    haStatus: initial.haStatus ?? ('connected' as HaConnectionStatus),
    entities: ENTITIES,
    onOpenEntity,
  };
  const view = render(<CommandToasts {...props} />);
  const update = (next: Partial<typeof props>) => view.rerender(<CommandToasts {...props} {...next} />);
  return { ...view, onOpenEntity, update };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ToastViewport', () => {
  it('uses alert for failures and status for the rest, with a close button and an Open action', () => {
    const onDismiss = vi.fn();
    const onOpenEntity = vi.fn();
    render(
      <ToastViewport
        toasts={[toast(), toast({ id: 'toast-2', tone: 'success', title: 'Back online', entityId: undefined })]}
        onDismiss={onDismiss}
        onOpenEntity={onOpenEntity}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('Kitchen did not confirm');
    expect(screen.getByRole('status').textContent).toContain('Back online');
    // Only the toast about a device offers to open it.
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenEntity).toHaveBeenCalledWith('light.kitchen');
    expect(onDismiss).toHaveBeenCalledWith('toast-1');

    fireEvent.click(at(screen.getAllByRole('button', { name: 'Close notification' }), 1));
    expect(onDismiss).toHaveBeenCalledWith('toast-2');
  });

  it('offers Open only for devices that have a detail', () => {
    render(
      <ToastViewport
        toasts={[toast()]}
        onDismiss={vi.fn()}
        onOpenEntity={vi.fn()}
        canOpenEntity={() => false}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
  });

  it('dismisses itself after the duration, but not while hovered or focused', () => {
    const onDismiss = vi.fn();
    render(<ToastViewport toasts={[toast()]} onDismiss={onDismiss} />);
    const region = screen.getByRole('region', { name: 'Notifications' });

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1000));
    fireEvent.mouseEnter(region);
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS * 3));
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.mouseLeave(region);
    fireEvent.focus(screen.getByRole('button', { name: 'Close notification' }));
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS * 3));
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.blur(screen.getByRole('button', { name: 'Close notification' }));
    act(() => vi.advanceTimersByTime(1000));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(600));
    expect(onDismiss).toHaveBeenCalledWith('toast-1');
  });

  it('closes the focused toast with Escape', () => {
    const onDismiss = vi.fn();
    render(<ToastViewport toasts={[toast()]} onDismiss={onDismiss} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close notification' }), { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('toast-1');
  });
});

describe('CommandToasts', () => {
  it('toasts an unconfirmed command once, by device name, and lets it be opened', () => {
    const now = Date.now();
    const view = renderLayer();
    view.update({ statuses: timedOut(now) });

    expect(screen.getByRole('alert').textContent).toContain('Kitchen did not confirm');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(view.onOpenEntity).toHaveBeenCalledWith('light.kitchen');
    expect(screen.queryByRole('alert')).toBeNull();

    // The same outcome for the same device a moment later is not repeated.
    act(() => vi.advanceTimersByTime(1000));
    view.update({ statuses: timedOut(Date.now()) });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when a failed command is confirmed late', () => {
    const now = Date.now();
    const view = renderLayer({ statuses: {} });
    view.update({ statuses: timedOut(now) });
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS));
    expect(screen.queryByRole('alert')).toBeNull();

    const late = must(timedOut(now)['light-toggle'], 'light-toggle');
    view.update({
      statuses: {
        'light-toggle': { ...late, phase: 'confirmed', rollbackReason: undefined, late: true, updatedAt: Date.now() },
      },
    });
    expect(screen.getByRole('status').textContent).toContain('Kitchen confirmed late');
  });

  it('ignores statuses that were already old when the layer saw them', () => {
    renderLayer({ statuses: timedOut(Date.now() - 60_000) });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reports a lost connection only past the grace, then that it is back', () => {
    const view = renderLayer({ haStatus: 'connected' });

    // A blip that heals inside the grace says nothing at all.
    view.update({ haStatus: 'reconnecting' });
    act(() => vi.advanceTimersByTime(CONNECTION_LOST_GRACE_MS - 500));
    view.update({ haStatus: 'connected' });
    act(() => vi.advanceTimersByTime(CONNECTION_LOST_GRACE_MS));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();

    view.update({ haStatus: 'reconnecting' });
    act(() => vi.advanceTimersByTime(CONNECTION_LOST_GRACE_MS));
    expect(screen.getByRole('alert').textContent).toContain('Lost the connection to Home Assistant');

    view.update({ haStatus: 'connected' });
    // "Back" takes the place of "lost" rather than stacking under it.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Connected to Home Assistant again');
  });

  it('says nothing about a first connection or a chosen disconnect', () => {
    const view = renderLayer({ haStatus: 'connecting' });
    act(() => vi.advanceTimersByTime(CONNECTION_LOST_GRACE_MS * 2));
    view.update({ haStatus: 'connected' });
    view.update({ haStatus: 'disconnected_by_user' });
    act(() => vi.advanceTimersByTime(CONNECTION_LOST_GRACE_MS * 2));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
