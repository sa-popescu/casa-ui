import { useEffect, useState, type ComponentType } from 'react';
import { sceneDef, skyGradient } from './sceneDefs';
import { sceneInk, type WeatherSceneSpec } from './sceneModel';
import type { SceneLoopOptions, SceneStats } from './useSceneLoop';
import './weatherScene.css';

type SceneCanvas = ComponentType<SceneLoopOptions>;

let canvasModule: Promise<SceneCanvas> | null = null;
let loadedCanvas: SceneCanvas | null = null;

/** The drawing code, loaded once on first use; a failed load is tried again next time. */
export function loadSceneCanvas(): Promise<SceneCanvas> {
  canvasModule ??= import('./WeatherSceneCanvas').then(
    (module) => {
      loadedCanvas = module.WeatherSceneCanvas;
      return module.WeatherSceneCanvas;
    },
    (error: unknown) => {
      canvasModule = null;
      throw error;
    },
  );
  return canvasModule;
}

export type WeatherSceneMode = 'animated' | 'still';

export type WeatherSceneProps = {
  spec: WeatherSceneSpec;
  mode: WeatherSceneMode;
  /** Drops on the glass when it rains. */
  glass: boolean;
  /** The screen sleeps: the picture stays, nothing moves. */
  paused?: boolean;
  maxFps?: number;
  /** Fades the bottom into the page under it. */
  fade?: boolean;
  /** What the moving scene measures of itself, every couple of seconds. */
  onStats?: (stats: SceneStats) => void;
  className?: string;
};

/**
 * A live picture of the weather, filling its positioned parent: the sky at
 * once, the drawing over it as soon as its code has loaded (and only the sky
 * where it cannot load), and a shade on the side the text sits on. The text
 * over it takes the colour `data-ink` names.
 */
export function WeatherScene({ spec, mode, glass, paused = false, maxFps, fade = false, onStats, className }: WeatherSceneProps) {
  const [Canvas, setCanvas] = useState<SceneCanvas | null>(() => loadedCanvas);
  useEffect(() => {
    if (Canvas) return undefined;
    let alive = true;
    loadSceneCanvas().then(
      (component) => {
        if (alive) setCanvas(() => component);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [Canvas]);

  return (
    <div
      className={className ? `cx-weather-scene ${className}` : 'cx-weather-scene'}
      data-scene={spec.kind}
      data-night={spec.night || undefined}
      data-ink={sceneInk(spec)}
      style={{ background: skyGradient(sceneDef(spec)) }}
      aria-hidden="true"
      data-testid="weather-scene"
    >
      {Canvas ? <Canvas spec={spec} animated={mode === 'animated'} glass={glass} paused={paused} maxFps={maxFps} onStats={onStats} /> : null}
      <div className="cx-weather-scene__scrim" />
      {fade ? <div className="cx-weather-scene__fade" /> : null}
    </div>
  );
}
