import { useRef } from 'react';
import { useSceneLoop, type SceneLoopOptions } from './useSceneLoop';

/**
 * The drawn part of a weather scene. Loaded on its own the first time a scene
 * shows (WeatherScene.tsx), so the drawing code stays out of the cold start.
 */
export function WeatherSceneCanvas(props: SceneLoopOptions) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useSceneLoop(canvasRef, props);
  return <canvas ref={canvasRef} className="cx-weather-scene__canvas" aria-hidden="true" data-testid="weather-scene-canvas" />;
}
