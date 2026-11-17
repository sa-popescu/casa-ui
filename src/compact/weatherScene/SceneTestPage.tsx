import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { reportClientIssue } from '../../services/clientLog';
import { sceneKey, type WeatherSceneSpec } from './sceneModel';
import { describeStats } from './sceneHealth';
import type { SceneStats } from './useSceneLoop';
import { WeatherScene } from './WeatherScene';
import './weatherScene.css';

/**
 * The weather scene test: one weather on the whole screen for twenty
 * seconds, with what this screen manages (frames a second, quality, the
 * canvas) on top, then the result in the Casa UI log and back to Home. An
 * administrator opens it from This device, or on another screen through
 * the "navigate" command of Casa UI's devices.
 */

export const SCENE_TEST_WEATHERS = ['rain', 'storm', 'snow'] as const;
export type SceneTestWeather = (typeof SCENE_TEST_WEATHERS)[number];

const SPECS: Record<SceneTestWeather, WeatherSceneSpec> = {
  rain: { kind: 'rain', night: false, intensity: 'normal', windy: false },
  storm: { kind: 'storm', night: false, intensity: 'heavy', windy: true },
  snow: { kind: 'snow', night: false, intensity: 'normal', windy: false },
};

const TEST_SECONDS = 20;

type Props = { weather: SceneTestWeather; onDone: () => void };

export function SceneTestPage({ weather, onDone }: Props) {
  const { t, formatNumber } = useI18n();
  const spec = SPECS[weather];
  const [left, setLeft] = useState(TEST_SECONDS);
  const [stats, setStats] = useState<SceneStats | null>(null);
  // Every report of the run, for the slowest and the last.
  const runRef = useRef<SceneStats[]>([]);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, TEST_SECONDS - Math.floor((Date.now() - started) / 1000));
      setLeft(remaining);
      if (remaining > 0) return;
      window.clearInterval(timer);
      const run = runRef.current;
      const last = run[run.length - 1];
      const slowest = run.reduce<SceneStats | null>((low, entry) => (!low || entry.fps < low.fps ? entry : low), null);
      reportClientIssue({
        kind: 'render',
        level: 'warning',
        message: last
          ? `Weather scene test: ${describeStats(sceneKey(spec), last)}; slowest ${Math.round(slowest!.fps)} fps; ${run.length} samples`
          : `Weather scene test: ${sceneKey(spec)} drew nothing in ${TEST_SECONDS} s`,
      });
      onDoneRef.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [spec]);

  const record = (next: SceneStats) => {
    runRef.current.push(next);
    setStats(next);
  };

  return (
    <div className="cx-scene-test" data-testid="scene-test">
      <WeatherScene spec={spec} mode="animated" glass onStats={record} />
      <div className="cx-scene-test__panel" role="status">
        <strong>{t(`devices.sceneTest.weather.${weather}` as TranslationKey)}</strong>
        <span>
          {stats
            ? t('devices.sceneTest.stats', {
                fps: Math.round(stats.fps),
                target: stats.maxFps,
                quality: Math.round(stats.quality * 100),
                width: stats.width,
                height: stats.height,
                scale: formatNumber(stats.scale),
              })
            : t('devices.sceneTest.measuring')}
        </span>
        <span>{t('devices.sceneTest.left', { count: left })}</span>
        <button type="button" className="ui-button" onClick={onDone}>
          {t('devices.sceneTest.stop')}
        </button>
      </div>
    </div>
  );
}
