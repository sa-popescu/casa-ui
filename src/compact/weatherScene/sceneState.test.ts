import { describe, expect, it } from 'vitest';
import { fakeCanvasFactory, fakeContext } from './fakeCanvas.fixture';
import { flashAt, jagged, makeBolt, stepLightning } from './lightning';
import { createRng, fractalNoise } from './noise';
import { sceneDef } from './sceneDefs';
import type { SceneKind, WeatherSceneSpec } from './sceneModel';
import { renderFrame } from './sceneRenderer';
import { buildScene, newDrop } from './sceneState';

const spec = (kind: SceneKind, night = false): WeatherSceneSpec => ({ kind, night, intensity: 'normal', windy: false });
const build = (kind: SceneKind, options: { glass?: boolean; quality?: number; night?: boolean } = {}) =>
  buildScene(sceneDef(spec(kind, options.night)), 800, 400, { factory: fakeCanvasFactory, glass: options.glass ?? true, quality: options.quality ?? 1 });

describe('noise', () => {
  it('gives the same numbers for the same seed', () => {
    const first = createRng(7);
    const second = createRng(7);
    expect([first(), first(), first()]).toEqual([second(), second(), second()]);
    expect(createRng(8)()).not.toBe(createRng(7)());
  });

  it('wraps around horizontally, so a layer drifts without a seam, and stays between 0 and 1', () => {
    const noise = fractalNoise(11, 4);
    for (const [x, y] of [[0, 0.5], [0.3, 1.2], [1.7, 0.1]] as const) {
      expect(noise(x + 4, y)).toBeCloseTo(noise(x, y), 6);
      expect(noise(x, y)).toBeGreaterThanOrEqual(0);
      expect(noise(x, y)).toBeLessThanOrEqual(1);
    }
  });
});

describe('buildScene', () => {
  it('fills a rain scene with drops, glass and two cloud layers', () => {
    const scene = build('rain');
    expect(scene.drops).toHaveLength(420);
    expect(scene.beads).toHaveLength(75);
    expect(scene.layers).toHaveLength(2);
    expect(scene.streak).not.toBeNull();
    expect(scene.bead).not.toBeNull();
  });

  it('leaves the glass dry when asked, and draws less at a lower quality', () => {
    expect(build('rain', { glass: false }).beads).toHaveLength(0);
    expect(build('rain', { quality: 0.5 }).drops).toHaveLength(210);
  });

  it('has snow, stars or fog where the scene asks for them', () => {
    expect(build('snow').flakes).toHaveLength(240);
    expect(build('clear', { night: true }).stars).toHaveLength(170);
    expect(build('fog').fog).toHaveLength(2);
    expect(build('clear').drops).toHaveLength(0);
  });

  it('places most drops far away and only a few close', () => {
    const bins = [0, 0, 0];
    for (const drop of build('storm').drops) bins[drop.bin] = (bins[drop.bin] ?? 0) + 1;
    expect(bins[0]).toBeGreaterThan(bins[1] ?? 0);
    expect(bins[1]).toBeGreaterThan(bins[2] ?? 0);
  });

  it('starts a new drop above the scene, a first one anywhere in it', () => {
    const scene = build('rain');
    const above = newDrop(scene, 0.9, false);
    expect(above.y).toBeLessThan(-scene.rainRadius + 0.001);
    expect(above.bin).toBe(2);
  });
});

describe('lightning', () => {
  it('flashes twice and fades within two thirds of a second', () => {
    expect(flashAt(0)).toBe(1);
    expect(flashAt(0.1)).toBe(0.22);
    expect(flashAt(0.14)).toBeGreaterThan(0.5);
    expect(flashAt(0.5)).toBeGreaterThan(0);
    expect(flashAt(0.7)).toBeNull();
  });

  it('draws a jagged bolt that still starts and ends where it should', () => {
    const rand = createRng(3);
    const line = jagged([10, 0], [40, 300], 0.32, rand);
    expect(line[0]).toEqual([10, 0]);
    expect(line[line.length - 1]).toEqual([40, 300]);
    expect(line.length).toBe(65);
    const bolt = makeBolt({ width: 800, height: 400, rand });
    expect(bolt.branches.length).toBeGreaterThanOrEqual(2);
  });

  it('strikes when one is due and is dark again afterwards', () => {
    const scene = build('storm');
    scene.lightning.nextStrike = 0.01;
    stepLightning(scene, 0.02);
    expect(scene.lightning.flash).toBeGreaterThan(0);
    for (let step = 0; step < 20; step += 1) stepLightning(scene, 0.05);
    expect(scene.lightning.age).toBe(-1);
  });
});

describe('renderFrame', () => {
  it('draws every scene for a while without failing', () => {
    for (const kind of ['clear', 'partly', 'cloudy', 'rain', 'storm', 'snow', 'fog'] as const) {
      for (const night of [false, true]) {
        const scene = build(kind, { night });
        const context = fakeContext();
        for (let frame = 0; frame < 120; frame += 1) renderFrame(context, scene, frame / 30, 1 / 30, 1);
        expect(context.calls.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps every drop inside its frame as the rain falls', () => {
    const scene = build('storm');
    const context = fakeContext();
    for (let frame = 0; frame < 600; frame += 1) renderFrame(context, scene, frame / 30, 1 / 30, 1);
    for (const drop of scene.drops) {
      expect(drop.y).toBeLessThanOrEqual(scene.rainRadius + drop.length);
      expect(drop.y).toBeGreaterThanOrEqual(-scene.rainRadius * 1.41);
    }
  });

  it('runs drops down the glass and lets them dry', () => {
    const scene = build('rain');
    const context = fakeContext();
    for (let frame = 0; frame < 300; frame += 1) renderFrame(context, scene, frame / 30, 1 / 30, 1);
    expect(scene.trail.length).toBeGreaterThan(0);
    expect(scene.sliders.length).toBeLessThanOrEqual(5);
    expect(scene.beads).toHaveLength(75);
  });
});
