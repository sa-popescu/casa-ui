// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceOverlays } from './DeviceOverlays';

const NOTHING = {
  cameraNotice: false,
  dim: 0,
  lockedUntil: null,
  messages: [],
  onCloseMessage: () => undefined,
  onSeenMessage: () => undefined,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DeviceOverlays', () => {
  it('draws nothing while nothing was asked for', () => {
    render(<DeviceOverlays {...NOTHING} />);
    expect(document.body.querySelector('[data-testid^="device-"]')).toBeNull();
  });

  it('says that the camera sends only where its owner wants the notice', () => {
    const { rerender } = render(<DeviceOverlays {...NOTHING} cameraNotice />);
    expect(screen.getByTestId('device-camera-live')).toBeTruthy();
    rerender(<DeviceOverlays {...NOTHING} cameraNotice={false} />);
    expect(screen.queryByTestId('device-camera-live')).toBeNull();
  });

  it('lays the dark layer as deep as asked, without taking touches', () => {
    render(<DeviceOverlays {...NOTHING} dim={60} />);
    const layer = screen.getByTestId('device-dim');
    expect(layer.style.opacity).toBe('0.6');
    expect(layer.className).toContain('pointer-events-none');
  });

  it('counts down the lock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-06T10:00:00Z'));
    render(<DeviceOverlays {...NOTHING} lockedUntil={Date.now() + 65_000} />);
    expect(screen.getByTestId('device-touch-lock').textContent).toContain('1:05');
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('device-touch-lock').textContent).toContain('1:00');
  });

  it('shows a message from an older integration with who sent it and a way to close it', () => {
    const onCloseMessage = vi.fn();
    render(
      <DeviceOverlays {...NOTHING} messages={[{ id: 7, text: 'Masa e gata', from: 'Andrei', receipt: null }]} onCloseMessage={onCloseMessage} />,
    );
    const message = screen.getByTestId('device-message');
    expect(message.textContent).toContain('Masa e gata');
    expect(message.textContent).toContain('Andrei');
    fireEvent.click(screen.getByRole('button'));
    expect(onCloseMessage).toHaveBeenCalledWith(7);
  });

  it('offers Seen on a message the integration gave an id, and says which one was seen', () => {
    const onSeenMessage = vi.fn();
    const onCloseMessage = vi.fn();
    render(
      <DeviceOverlays
        {...NOTHING}
        messages={[{ id: 8, text: 'Masa e gata', from: 'Andrei', receipt: '0123456789abcdef' }]}
        onCloseMessage={onCloseMessage}
        onSeenMessage={onSeenMessage}
      />,
    );
    // One button only: Seen closes it too.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('device-message-seen'));
    expect(onSeenMessage).toHaveBeenCalledWith(8, '0123456789abcdef');
    expect(onCloseMessage).not.toHaveBeenCalled();
  });
});
