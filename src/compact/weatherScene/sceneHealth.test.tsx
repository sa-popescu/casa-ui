import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { reportClientIssue } from '../../services/clientLog';
import { resetSceneReports, slowSceneReporter } from './sceneHealth';
import { SceneTestPage } from './SceneTestPage';
import type { SceneStats } from './useSceneLoop';

vi.mock('../../services/clientLog', () => ({ reportClientIssue: vi.fn() }));

const report = vi.mocked(reportClientIssue);
const stats = (fps: number, quality = 1): SceneStats => ({ fps, maxFps: 30, quality, width: 1920, height: 1200, scale: 1.5, drawMs: 4.25 });

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  report.mockClear();
  resetSceneReports();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a weather scene that runs slowly', () => {
  it('is told to the log once, after ten seconds of it, with what it measured', () => {
    const onStats = slowSceneReporter('storm-day-heavy-windy');
    for (let index = 0; index < 4; index += 1) onStats(stats(14));
    expect(report).not.toHaveBeenCalled();
    onStats(stats(14));
    expect(report).toHaveBeenCalledWith({
      kind: 'render',
      level: 'warning',
      message: 'Weather scene runs slowly: storm-day-heavy-windy, 14 fps of 30, quality 100%, canvas 1920x1200 at 1.5x, draw 4.3 ms',
    });
    for (let index = 0; index < 10; index += 1) onStats(stats(10));
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('is not told while it keeps up, nor after a slow moment', () => {
    const onStats = slowSceneReporter('rain-day-normal');
    [29, 14, 14, 29, 14, 14, 14, 14, 30].forEach((fps) => onStats(stats(fps)));
    expect(report).not.toHaveBeenCalled();
  });

  it('counts as slow once it had to draw less', () => {
    const onStats = slowSceneReporter('snow-day-normal');
    for (let index = 0; index < 5; index += 1) onStats(stats(30, 0.7));
    expect(report).toHaveBeenCalledTimes(1);
  });
});

describe('the weather scene test', () => {
  it('shows the weather for twenty seconds, tells the log and goes back', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<SceneTestPage weather="storm" onDone={onDone} />, { wrapper: I18nProvider });
    expect(screen.getByText('Storm')).toBeTruthy();
    expect(screen.getByText('Back to Home in 20 seconds')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(19_000);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1_500);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
    // The test page here has no canvas to draw on.
    expect(report).toHaveBeenCalledWith({ kind: 'render', level: 'warning', message: 'Weather scene test: storm-day-heavy-windy drew nothing in 20 s' });
  });
});
