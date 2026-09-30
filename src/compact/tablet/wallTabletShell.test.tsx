// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WALL_TABLET_SETTINGS, type WallTabletSettings } from '../../services/wallTabletSettings';
import { LONG_PRESS_MS, LongPressButton } from './LongPressButton';
import { useWallTabletShellValue } from './wallTabletShell';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LongPressButton', () => {
  it('acts only after a long press', () => {
    const onConfirm = vi.fn();
    render(
      <LongPressButton onConfirm={onConfirm} hint="Hold the button for a second to start editing.">
        Edit
      </LongPressButton>,
    );
    const button = screen.getByRole('button', { name: 'Edit' });
    fireEvent.pointerDown(button, { button: 0 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    });
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.pointerUp(button);
    // The click that ends the hold does not act a second time.
    fireEvent.click(button, { detail: 1 });
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('explains itself after a short tap instead of acting', () => {
    const onConfirm = vi.fn();
    render(
      <LongPressButton onConfirm={onConfirm} hint="Hold the button for a second to start editing.">
        Edit
      </LongPressButton>,
    );
    const button = screen.getByRole('button', { name: 'Edit' });
    fireEvent.pointerDown(button, { button: 0 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    expect(onConfirm).not.toHaveBeenCalled();
    // Shown next to the button, and said through the app's live region.
    expect(document.querySelector('.cx-long-press__hint')?.textContent).toBe(
      'Hold the button for a second to start editing.',
    );
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId('cx-live-region').textContent).toBe('Hold the button for a second to start editing.');
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(document.querySelector('.cx-long-press__hint')).toBeNull();
  });

  it('acts at once from the keyboard', () => {
    const onConfirm = vi.fn();
    render(
      <LongPressButton onConfirm={onConfirm} hint="Hold">
        Edit
      </LongPressButton>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }), { detail: 0 });
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('useWallTabletShellValue', () => {
  const on: WallTabletSettings = { ...DEFAULT_WALL_TABLET_SETTINGS, quickEntityIds: [], enabled: true };

  type Props = { settings: WallTabletSettings; isHomeView: boolean; canToggleEditMode: boolean; isEditMode: boolean };

  function renderShell(initial: Props) {
    const navigateHome = vi.fn();
    const enterEditMode = vi.fn();
    const view = renderHook(
      (props: Props) =>
        useWallTabletShellValue({
          ...props,
          canEditDashboard: true,
          navigateHome,
          enterEditMode,
          isBabyMonitorAvailable: false,
        }),
      { initialProps: initial },
    );
    return { ...view, navigateHome, enterEditMode };
  }

  it('keeps the navigation’s Edit entry only as the way out while the mode is on', () => {
    const { result, rerender } = renderShell({ settings: on, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(result.current.allowsNavigationEdit).toBe(false);
    rerender({ settings: on, isHomeView: true, canToggleEditMode: true, isEditMode: true });
    expect(result.current.allowsNavigationEdit).toBe(true);
    rerender({ settings: { ...on, enabled: false }, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(result.current.allowsNavigationEdit).toBe(true);
  });

  it('marks the app root for the bigger tiles', () => {
    const { result, rerender } = renderShell({ settings: on, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(result.current.appAttributes).toEqual({ 'data-wall-tablet': '', 'data-tablet-tiles': 'large' });
    rerender({ settings: { ...on, largeTiles: false }, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(result.current.appAttributes['data-tablet-tiles']).toBeUndefined();
    rerender({ settings: { ...on, enabled: false }, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(result.current.appAttributes['data-wall-tablet']).toBeUndefined();
  });

  it('opens Home from Settings and starts editing once Home can be edited', () => {
    const { result, rerender, navigateHome, enterEditMode } = renderShell({
      settings: on,
      isHomeView: false,
      canToggleEditMode: false,
      isEditMode: false,
    });
    act(() => result.current.value.requestEditHome());
    expect(navigateHome).toHaveBeenCalledOnce();
    expect(enterEditMode).not.toHaveBeenCalled();

    rerender({ settings: on, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(enterEditMode).toHaveBeenCalledOnce();

    // Only once per request.
    rerender({ settings: on, isHomeView: true, canToggleEditMode: true, isEditMode: false });
    expect(enterEditMode).toHaveBeenCalledOnce();
  });
});
