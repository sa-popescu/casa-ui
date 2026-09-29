// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { CameraPtzJoystick, resolveArrowDirection } from './CameraPtzJoystick';

function renderJoystick() {
  const onDirectionStart = vi.fn();
  const onDirectionStop = vi.fn();
  render(
    <I18nProvider>
      <CameraPtzJoystick activeDirection={null} onDirectionStart={onDirectionStart} onDirectionStop={onDirectionStop} compact />
      <button type="button">Elsewhere</button>
    </I18nProvider>,
  );
  return { onDirectionStart, onDirectionStop, pad: screen.getByRole('group', { name: 'Camera movement' }) };
}

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('resolveArrowDirection', () => {
  it('combines two arrows into a diagonal and cancels opposite ones', () => {
    expect(resolveArrowDirection(new Set(['ArrowUp']))).toBe('up');
    expect(resolveArrowDirection(new Set(['ArrowUp', 'ArrowLeft']))).toBe('up_left');
    expect(resolveArrowDirection(new Set(['ArrowDown', 'ArrowRight']))).toBe('down_right');
    expect(resolveArrowDirection(new Set(['ArrowUp', 'ArrowDown']))).toBeNull();
    expect(resolveArrowDirection(new Set(['ArrowUp', 'ArrowDown', 'ArrowRight']))).toBe('right');
    expect(resolveArrowDirection(new Set())).toBeNull();
  });
});

describe('CameraPtzJoystick', () => {
  it('moves while arrow keys are held, diagonally for two, and stops on release', () => {
    const { onDirectionStart, onDirectionStop } = renderJoystick();
    const up = screen.getByRole('button', { name: 'PTZ up' });
    up.focus();

    fireEvent.keyDown(up, { key: 'ArrowUp' });
    fireEvent.keyDown(up, { key: 'ArrowUp', repeat: true });
    fireEvent.keyDown(up, { key: 'ArrowLeft' });
    fireEvent.keyUp(up, { key: 'ArrowUp' });
    fireEvent.keyUp(up, { key: 'ArrowLeft' });

    expect(onDirectionStart.mock.calls.map(([direction]) => direction)).toEqual(['up', 'up_left', 'left']);
    expect(onDirectionStop).toHaveBeenCalledTimes(1);
  });

  it('holds the focused direction with Enter or Space', () => {
    const { onDirectionStart, onDirectionStop } = renderJoystick();
    const down = screen.getByRole('button', { name: 'PTZ down' });

    fireEvent.keyDown(down, { key: 'Enter' });
    fireEvent.keyUp(down, { key: 'Enter' });
    fireEvent.keyDown(down, { key: ' ' });
    fireEvent.keyUp(down, { key: ' ' });

    expect(onDirectionStart.mock.calls).toEqual([['down'], ['down']]);
    expect(onDirectionStop).toHaveBeenCalledTimes(2);
  });

  it('stops on Escape and when focus leaves the pad mid-move', () => {
    const { onDirectionStart, onDirectionStop } = renderJoystick();
    const right = screen.getByRole('button', { name: 'PTZ right' });

    fireEvent.keyDown(right, { key: 'ArrowRight' });
    fireEvent.keyDown(right, { key: 'Escape' });
    expect(onDirectionStop).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(right, { key: 'ArrowRight' });
    fireEvent.blur(right, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(onDirectionStart).toHaveBeenCalledTimes(2);
    expect(onDirectionStop).toHaveBeenCalledTimes(2);
  });

  it('describes the keys and keeps every button at least 44 px with a focus ring', () => {
    const { pad } = renderJoystick();
    expect(pad.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(pad.getAttribute('aria-describedby') ?? '')?.textContent).toContain('Hold an arrow key');
    for (const button of screen.getAllByRole('button').filter((candidate) => pad.contains(candidate))) {
      expect(button.className).toContain('h-11 w-11');
      expect(button.className).toContain('focus-visible:outline-2');
      expect(button.className).not.toContain('backdrop-blur');
    }
  });

  it('still drives the camera with a pointer', () => {
    const { onDirectionStart, onDirectionStop } = renderJoystick();
    const left = screen.getByRole('button', { name: 'PTZ left' });
    fireEvent.pointerDown(left, { pointerId: 1 });
    fireEvent.pointerUp(left, { pointerId: 1 });
    expect(onDirectionStart).toHaveBeenCalledWith('left');
    expect(onDirectionStop).toHaveBeenCalled();
  });
});
