// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraPlayerSheet } from './CameraPlayerSheet';
import { closePlayerSheet, isPlayerSheetOpen, openPlayerSheet } from './playerSheet';

afterEach(() => {
  cleanup();
  act(() => closePlayerSheet());
});

describe('CameraPlayerSheet', () => {
  it('opens when the camera bar asks, and closes at its X or at Escape', () => {
    render(<CameraPlayerSheet connected callService={vi.fn(async () => true)} />);
    expect(screen.queryByTestId('camera-player-sheet')).toBeNull();

    act(() => openPlayerSheet());
    const close = screen.getByRole('button', { name: 'Close the music' });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(isPlayerSheetOpen()).toBe(false);
    expect(screen.queryByTestId('camera-player-sheet')).toBeNull();

    act(() => openPlayerSheet());
    // Escape closes the sheet only: the camera view under it never hears it.
    const underneath = vi.fn();
    window.addEventListener('keydown', underneath);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    window.removeEventListener('keydown', underneath);
    expect(isPlayerSheetOpen()).toBe(false);
    expect(underneath).not.toHaveBeenCalled();
  });
});
