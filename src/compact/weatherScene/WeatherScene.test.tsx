import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeContext, type FakeContext } from './fakeCanvas.fixture';
import type { WeatherSceneSpec } from './sceneModel';
import { loadSceneCanvas, WeatherScene } from './WeatherScene';

const RAIN: WeatherSceneSpec = { kind: 'rain', night: false, intensity: 'normal', windy: false };
const SNOW_DAY: WeatherSceneSpec = { kind: 'snow', night: false, intensity: 'normal', windy: false };

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let context: FakeContext | null;

function runFrames(count: number, stepMs = 34) {
  let now = 1000;
  for (let index = 0; index < count; index += 1) {
    const pending = [...frames.entries()];
    frames.clear();
    now += stepMs;
    for (const [, callback] of pending) callback(now);
  }
}

beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  context = fakeContext();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = nextFrame;
    nextFrame += 1;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderScene(props: Partial<Parameters<typeof WeatherScene>[0]> = {}) {
  await loadSceneCanvas();
  render(<WeatherScene spec={RAIN} mode="animated" glass {...props} />);
  return screen.findByTestId('weather-scene-canvas');
}

describe('WeatherScene', () => {
  it('shows the sky at once and says which ink its text takes', async () => {
    await renderScene({ spec: SNOW_DAY });
    const scene = screen.getByTestId('weather-scene');
    expect(scene.getAttribute('data-scene')).toBe('snow');
    expect(scene.getAttribute('data-ink')).toBe('dark');
    expect(scene.style.background).toContain('linear-gradient');
  });

  it('draws frame after frame while animated', async () => {
    await renderScene();
    expect(frames.size).toBe(1);
    act(() => runFrames(5));
    expect(context?.calls).toContain('drawImage');
    expect(frames.size).toBe(1);
  });

  it('says every couple of seconds how many frames it really drew, and on what', async () => {
    const onStats = vi.fn();
    await renderScene({ onStats });
    act(() => runFrames(70));
    expect(onStats).toHaveBeenCalled();
    const [stats] = onStats.mock.calls[0]!;
    expect(stats).toMatchObject({ maxFps: 30, quality: 1, width: 800, height: 400, scale: 1 });
    expect(stats.fps).toBeGreaterThan(28);
    expect(stats.fps).toBeLessThan(31);
  });

  it('draws one still picture and asks for no frames when paused or still', async () => {
    await renderScene({ paused: true });
    expect(frames.size).toBe(0);
    expect(context?.calls).toContain('drawImage');
    cleanup();
    context = fakeContext();
    await renderScene({ mode: 'still' });
    expect(frames.size).toBe(0);
    expect(context.calls).toContain('clearRect');
  });

  it('stops while the page is hidden and goes on when it shows again', async () => {
    await renderScene();
    const hidden = vi.spyOn(Document.prototype, 'hidden', 'get').mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(frames.size).toBe(0);
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(frames.size).toBe(1);
  });

  it('stops for good when it goes away', async () => {
    await renderScene();
    cleanup();
    expect(frames.size).toBe(0);
  });

  it('keeps to the sky where the browser cannot draw', async () => {
    context = null;
    await renderScene();
    expect(frames.size).toBe(0);
    expect(screen.getByTestId('weather-scene').style.background).toContain('linear-gradient');
  });
});
