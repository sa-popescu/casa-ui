import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rgb = [number, number, number];

function luminance([red, green, blue]: Rgb) {
  const channels = [red, green, blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: Rgb, background: Rgb) {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + 0.05) / (dark + 0.05);
}

function composite(foreground: Rgb, alpha: number, background: Rgb): Rgb {
  return foreground.map((channel, index) =>
    Math.round(channel * alpha + background[index] * (1 - alpha)),
  ) as Rgb;
}

describe('semantic theme contrast', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/assets/index.css'), 'utf8');

  const LIGHT_CANVAS: Rgb = [243, 243, 241];
  const LIGHT_SURFACE: Rgb = [255, 255, 255];
  const DARK_CANVAS: Rgb = [14, 15, 17];
  const DARK_SURFACE: Rgb = [23, 25, 28];

  it.each([
    ['Light primary', [22, 23, 26], LIGHT_CANVAS],
    ['Light secondary', [91, 96, 104], LIGHT_CANVAS],
    ['Light tertiary', [102, 107, 115], LIGHT_CANVAS],
    ['Dark primary', [236, 237, 238], DARK_CANVAS],
    ['Dark secondary', [160, 166, 173], DARK_CANVAS],
    ['Dark tertiary', [134, 140, 148], DARK_CANVAS],
  ] as Array<[string, Rgb, Rgb]>)('%s text meets WCAG AA on the canvas', (_label, text, canvas) => {
    expect(contrast(text, canvas)).toBeGreaterThanOrEqual(4.5);
  });

  // Tiles and rows sit on the surface, one step lighter than the dark canvas.
  it.each([
    ['Light secondary', [91, 96, 104], LIGHT_SURFACE],
    ['Light tertiary', [102, 107, 115], LIGHT_SURFACE],
    ['Dark secondary', [160, 166, 173], DARK_SURFACE],
    ['Dark tertiary', [134, 140, 148], DARK_SURFACE],
    ['Dark accent text', [143, 184, 255], DARK_SURFACE],
    ['Light accent text', [31, 95, 209], LIGHT_SURFACE],
  ] as Array<[string, Rgb, Rgb]>)('%s text meets WCAG AA on a surface', (_label, text, surface) => {
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps white labels readable on the strong accent used by buttons', () => {
    expect(contrast([255, 255, 255], [37, 99, 235])).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['dark light', [226, 192, 122], [43, 36, 22]],
    ['dark power', [143, 217, 163], [17, 38, 29]],
    ['dark cool', [156, 199, 255], [19, 35, 58]],
    ['dark warning', [246, 199, 122], [42, 31, 16]],
    ['light light', [122, 79, 0], [255, 246, 224]],
    ['light power', [30, 107, 50], [234, 247, 238]],
    ['light cool', [31, 95, 209], [232, 241, 255]],
    ['light warning', [143, 74, 0], [255, 244, 229]],
  ] as Array<[string, Rgb, Rgb]>)('the %s tile status text meets WCAG AA', (_label, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the audited semantic colors in the global theme contract', () => {
    expect(css).toContain('--ui-bg-canvas: #f3f3f1');
    expect(css).toContain('--ui-text-primary: #16171a');
    expect(css).toContain('--ui-text-secondary: #5b6068');
    expect(css).toContain('--ui-text-tertiary: #666b73');
    expect(css).toContain('--ui-bg-canvas: #0e0f11');
    expect(css).toContain('--ui-text-primary: #ecedee');
    expect(css).toContain('--ui-text-secondary: #a0a6ad');
    expect(css).toContain('--ui-text-tertiary: #868c94');
    expect(css).toContain('--ui-tone-light-text: #7a4f00');
    expect(css).toContain('--ui-tone-power-text: #1e6b32');
  });
});
