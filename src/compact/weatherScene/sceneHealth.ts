import { reportClientIssue } from '../../services/clientLog';
import type { SceneStats } from './useSceneLoop';

/**
 * Tells the Casa UI log, once, that a weather scene runs slowly on this
 * screen, with what it measured, so a slow tablet shows up in Settings ›
 * Advanced (and in Home Assistant's log) without anyone watching it. Also
 * what the scene test (SceneTestPage.tsx) sends at its end.
 */

// A scene runs slowly below this share of the frames it aims for...
const SLOW_SHARE = 0.75;
// ...over this many reports in a row (two seconds each).
const SLOW_REPORTS = 5;

// Scenes already reported in this page's life.
const reported = new Set<string>();

/** One line with what the scene measured, for the log. */
export function describeStats(sceneKey: string, stats: SceneStats) {
  return [
    sceneKey,
    `${Math.round(stats.fps)} fps of ${stats.maxFps}`,
    `quality ${Math.round(stats.quality * 100)}%`,
    `canvas ${stats.width}x${stats.height} at ${stats.scale}x`,
    `draw ${stats.drawMs.toFixed(1)} ms`,
  ].join(', ');
}

export function isSlow(stats: SceneStats) {
  return stats.fps < stats.maxFps * SLOW_SHARE || stats.quality < 1;
}

/** A stats handler for one scene: reports it once after it stayed slow for a while. */
export function slowSceneReporter(sceneKey: string) {
  let slowInRow = 0;
  return (stats: SceneStats) => {
    if (reported.has(sceneKey)) return;
    slowInRow = isSlow(stats) ? slowInRow + 1 : 0;
    if (slowInRow < SLOW_REPORTS) return;
    reported.add(sceneKey);
    reportClientIssue({ kind: 'render', level: 'warning', message: `Weather scene runs slowly: ${describeStats(sceneKey, stats)}` });
  };
}

/** For tests: forget what was reported. */
export function resetSceneReports() {
  reported.clear();
}
