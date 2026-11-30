import { describe, expect, it } from 'vitest';
import { hexToRgb } from './noise';
import { sceneAccent, sceneDef, skyGradient } from './sceneDefs';
import { SCENE_KINDS, sceneInk, type WeatherSceneSpec } from './sceneModel';

type Rgb = readonly [number, number, number];

function channel(value: number) {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]: Rgb) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a: Rgb, b: Rgb) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
function over(top: Rgb, alpha: number, under: Rgb): Rgb {
  return [top[0] * alpha + under[0] * (1 - alpha), top[1] * alpha + under[1] * (1 - alpha), top[2] * alpha + under[2] * (1 - alpha)];
}

const WHITE: Rgb = [255, 255, 255];
const DARK_INK: Rgb = hexToRgb('#0f1b2a');
// The shade at the text's side (weatherScene.css), white on the bright skies.
const SHADE: Rgb = [4, 12, 26];
const SHADE_ALPHA = 0.45;

const SPECS: WeatherSceneSpec[] = SCENE_KINDS.flatMap((kind) => [false, true].map((night) => ({ kind, night, intensity: 'normal' as const, windy: false })));

describe('sceneDef', () => {
  it('has a sky of three colours for every scene, by day and by night', () => {
    for (const spec of SPECS) {
      const def = sceneDef(spec);
      expect(def.sky).toHaveLength(3);
      for (const colour of def.sky) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(skyGradient(def)).toBe(`linear-gradient(180deg, ${def.sky[0]} 0%, ${def.sky[1]} 50%, ${def.sky[2]} 100%)`);
    }
  });

  it('rains in the rain and the storm, with lightning only in the storm', () => {
    const rain = sceneDef({ kind: 'rain', night: false, intensity: 'normal', windy: false });
    const storm = sceneDef({ kind: 'storm', night: true, intensity: 'normal', windy: false });
    expect(rain.rain?.count).toBe(420);
    expect(rain.lightning).toBeUndefined();
    expect(storm.rain?.count).toBe(900);
    expect(storm.lightning).toBe(true);
    expect(sceneDef({ kind: 'clear', night: true, intensity: 'normal', windy: false })).toMatchObject({ moon: true, stars: 1 });
  });

  it('scales the rain with its intensity and slants it with the wind', () => {
    const base = { kind: 'rain' as const, night: false, windy: false };
    const light = sceneDef({ ...base, intensity: 'light' }).rain;
    const heavy = sceneDef({ ...base, intensity: 'heavy' }).rain;
    expect(light?.count).toBeLessThan(420);
    expect(light?.sliders).toBeGreaterThanOrEqual(1);
    expect(heavy?.count).toBeGreaterThan(420);
    const windy = sceneDef({ ...base, intensity: 'normal', windy: true });
    expect(windy.rain?.angle).toBeGreaterThan(0.12);
    expect(windy.wind).toBeGreaterThanOrEqual(2);
  });

  it('does not change the table it starts from', () => {
    sceneDef({ kind: 'rain', night: false, intensity: 'heavy', windy: true });
    expect(sceneDef({ kind: 'rain', night: false, intensity: 'normal', windy: false }).rain?.count).toBe(420);
  });
});

describe('the text over a scene', () => {
  it('keeps 4.5:1 against the sky where the text sits, under its shade', () => {
    for (const spec of SPECS) {
      const def = sceneDef(spec);
      const dark = sceneInk(spec) === 'dark';
      const ink = dark ? DARK_INK : WHITE;
      const shade = dark ? WHITE : SHADE;
      // The top and the middle of the sky: the hero's text is in its upper part.
      for (const colour of [def.sky[0], def.sky[1]]) {
        const behind = over(shade, SHADE_ALPHA, hexToRgb(colour));
        expect(contrast(ink, behind), `${spec.kind} ${spec.night ? 'night' : 'day'} on ${colour}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps 3:1, for large text, against the brightest cloud', () => {
    for (const spec of SPECS) {
      const def = sceneDef(spec);
      if (!def.clouds) continue;
      const dark = sceneInk(spec) === 'dark';
      const cloud = over(hexToRgb(def.clouds.light), def.clouds.alpha, hexToRgb(def.sky[0]));
      const behind = over(dark ? WHITE : SHADE, SHADE_ALPHA, cloud);
      expect(contrast(dark ? DARK_INK : WHITE, behind), `${spec.kind} ${spec.night ? 'night' : 'day'}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('sceneAccent', () => {
  it('is a light colour on dark skies and a deep one on the bright skies', () => {
    expect(sceneAccent({ kind: 'rain', night: false })).toBe('#7fe3f2');
    expect(sceneAccent({ kind: 'snow', night: false })).toBe('#1f5fbf');
    expect(sceneAccent({ kind: 'fog', night: false })).toBe('#44546a');
    expect(sceneAccent({ kind: 'fog', night: true })).toBe('#d3dbe6');
  });
});

describe('the moon’s phase in a scene', () => {
  const moon = { phase: 0.1, south: true };

  it('goes where the moon is drawn, and nowhere else', () => {
    expect(sceneDef({ kind: 'clear', night: true, intensity: 'normal', windy: false, moon }).moonView).toEqual(moon);
    expect(sceneDef({ kind: 'cloudy', night: true, intensity: 'normal', windy: false, moon }).moonView).toBeUndefined();
  });
});
