import { useMemo, useRef } from 'react';
import { sceneKey } from './sceneModel';
import { slowSceneReporter } from './sceneHealth';
import { useSceneLoop, type SceneLoopOptions, type SceneStats } from './useSceneLoop';

/**
 * The drawn part of a weather scene. Loaded on its own the first time a scene
 * shows (WeatherScene.tsx), so the drawing code stays out of the cold start.
 * A scene that stays slow on this screen is told to the Casa UI log once
 * (sceneHealth.ts); the stats also go to whoever asked for them.
 */
export function WeatherSceneCanvas(props: SceneLoopOptions) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const key = sceneKey(props.spec);
  const report = useMemo(() => slowSceneReporter(key), [key]);
  const { onStats } = props;
  const handleStats = useMemo(
    () => (stats: SceneStats) => {
      report(stats);
      onStats?.(stats);
    },
    [onStats, report],
  );
  useSceneLoop(canvasRef, { ...props, onStats: handleStats });
  return <canvas ref={canvasRef} className="cx-weather-scene__canvas" aria-hidden="true" data-testid="weather-scene-canvas" />;
}
