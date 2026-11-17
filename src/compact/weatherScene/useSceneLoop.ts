import { useEffect, useRef, type RefObject } from 'react';
import { createCanvas } from './noise';
import { sceneDef } from './sceneDefs';
import { sceneKey, type WeatherSceneSpec } from './sceneModel';
import { renderFrame } from './sceneRenderer';
import { buildScene, type SceneState } from './sceneState';

export type SceneLoopOptions = {
  spec: WeatherSceneSpec;
  /** False: one still picture, redrawn only when the scene or the size changes. */
  animated: boolean;
  /** Drops on the glass when it rains. */
  glass: boolean;
  /** The screen sleeps or is covered: no frames until it wakes. */
  paused?: boolean;
  maxFps?: number;
  /** The most device pixels drawn per CSS pixel. */
  maxScale?: number;
  /** How the scene is doing, every couple of seconds while it moves. */
  onStats?: (stats: SceneStats) => void;
};

/** What a running scene measures of itself (sceneHealth.ts, the scene test). */
export type SceneStats = {
  /** Frames drawn per second over the last couple of seconds, and the most it aims for. */
  fps: number;
  maxFps: number;
  /** 1 for every drop and flake, less once the device was found slow. */
  quality: number;
  /** The canvas in device pixels, and how many of them per CSS pixel. */
  width: number;
  height: number;
  scale: number;
  /** How long one frame takes to draw in JavaScript, on average. */
  drawMs: number;
};

const DEFAULT_FPS = 30;
// A still picture shows the clouds where they would be after a while.
const STILL_TIME = 12;
// When frames take longer than this on average, there is less to draw.
const SLOW_FRAME_MS = 14;
const SAMPLE_FRAMES = 45;
const QUALITY_STEP = 0.7;
const QUALITY_FLOOR = 0.35;
// How often a moving scene says how it is doing.
const STATS_EVERY_MS = 2000;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Draws a weather scene into a canvas: at most `maxFps` frames a second while
 * the page is visible, nothing while it is hidden or `paused`, and one still
 * picture with reduced motion or when not `animated`. A device too slow for
 * the scene gets fewer drops, flakes and stars (kept for the next scenes).
 */
export function useSceneLoop(canvasRef: RefObject<HTMLCanvasElement | null>, options: SceneLoopOptions) {
  const { spec, animated, glass, paused = false, maxFps = DEFAULT_FPS, maxScale = 1.5, onStats } = options;
  // Read at each report, so a new callback does not start the scene again.
  const onStatsRef = useRef(onStats);
  onStatsRef.current = onStats;
  const key = sceneKey(spec);
  // The scene is rebuilt when its key changes; the latest spec is read here.
  const specRef = useRef(spec);
  specRef.current = spec;
  const qualityRef = useRef(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d') ?? null;
    if (!canvas || !context) return undefined;
    const still = !animated || paused || prefersReducedMotion();
    let scene: SceneState | null = null;
    let scale = 1;
    let frame = 0;
    let last = 0;
    let samples = 0;
    let sampled = 0;
    let builtWidth = 0;
    let builtHeight = 0;
    // Frames really drawn, and their drawing time, since the last report.
    let windowStart = 0;
    let windowFrames = 0;
    let windowDrawMs = 0;

    const build = (): SceneState | null => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return null;
      builtWidth = width;
      builtHeight = height;
      scale = Math.min(maxScale, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      scene = buildScene(sceneDef(specRef.current), width, height, { factory: createCanvas, glass, quality: qualityRef.current });
      return scene;
    };
    const drawStill = () => {
      const current = build();
      if (current) renderFrame(context, current, STILL_TIME, 0, scale);
    };

    const interval = 1000 / maxFps;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const current = scene ?? build();
      if (!current) return;
      if (last && now - last < interval - 1) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / maxFps;
      last = now;
      const begin = performance.now();
      renderFrame(context, current, now / 1000, dt, scale);
      const took = performance.now() - begin;
      sampled += took;
      samples += 1;
      if (!windowStart) windowStart = now;
      windowFrames += 1;
      windowDrawMs += took;
      if (now - windowStart >= STATS_EVERY_MS) {
        onStatsRef.current?.({
          fps: (windowFrames * 1000) / (now - windowStart),
          maxFps,
          quality: qualityRef.current,
          width: canvas.width,
          height: canvas.height,
          scale,
          drawMs: windowDrawMs / windowFrames,
        });
        windowStart = now;
        windowFrames = 0;
        windowDrawMs = 0;
      }
      if (samples >= SAMPLE_FRAMES) {
        const average = sampled / samples;
        samples = 0;
        sampled = 0;
        if (average > SLOW_FRAME_MS && qualityRef.current > QUALITY_FLOOR) {
          qualityRef.current = Math.max(QUALITY_FLOOR, qualityRef.current * QUALITY_STEP);
          build();
        }
      }
    };
    const start = () => {
      if (frame) return;
      last = 0;
      // A hidden page draws nothing: its time is not counted against the scene.
      windowStart = 0;
      windowFrames = 0;
      windowDrawMs = 0;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
        // Called once on observe too: only a real change of size rebuilds.
        if (canvas.clientWidth === builtWidth && canvas.clientHeight === builtHeight) return;
        if (still) drawStill();
        else scene = null;
      });
    observer?.observe(canvas);

    if (still) {
      drawStill();
    } else {
      document.addEventListener('visibilitychange', onVisibility);
      if (!document.hidden) start();
    }
    return () => {
      stop();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [animated, canvasRef, glass, key, maxFps, maxScale, paused]);
}
