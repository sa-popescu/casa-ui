// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceOverlays } from './DeviceOverlays';

const NOTHING = {
  cameraNotice: false,
  black: false,
  onWake: () => undefined,
  dim: 0,
  lockedUntil: null,
  messages: [],
  onCloseMessage: () => undefined,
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

  it('ends the black screen at a tap or a key', () => {
    const onWake = vi.fn();
    render(<DeviceOverlays {...NOTHING} black onWake={onWake} />);
    fireEvent.click(screen.getByTestId('device-black-screen'));
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onWake).toHaveBeenCalledTimes(2);
  });

  it('lays the dark layer as deep as asked, without taking touches', () => {
    render(<DeviceOverlays {...NOTHING} dim={60} />);
    const layer = screen.getByTestId('device-dim');
    expect(layer.style.opacity).toBe('0.6');
    expect(layer.className).toContain('pointer-events-none');
  });

  it('counts down the lock and keeps a key from waking a black screen under it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-06T10:00:00Z'));
    const onWake = vi.fn();
    render(<DeviceOverlays {...NOTHING} black onWake={onWake} lockedUntil={Date.now() + 65_000} />);
    expect(screen.getByTestId('device-touch-lock').textContent).toContain('1:05');
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('device-touch-lock').textContent).toContain('1:00');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onWake).not.toHaveBeenCalled();
  });

  it('shows a message with who sent it and a way to close it', () => {
    const onCloseMessage = vi.fn();
    render(<DeviceOverlays {...NOTHING} messages={[{ id: 7, text: 'Masa e gata', from: 'Andrei' }]} onCloseMessage={onCloseMessage} />);
    const message = screen.getByTestId('device-message');
    expect(message.textContent).toContain('Masa e gata');
    expect(message.textContent).toContain('Andrei');
    fireEvent.click(screen.getByRole('button'));
    expect(onCloseMessage).toHaveBeenCalledWith(7);
  });
});
