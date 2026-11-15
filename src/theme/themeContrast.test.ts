import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rgb = [number, number, number];

function linearChannel(channel: number) {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: Rgb) {
  return 0.2126 * linearChannel(red) + 0.7152 * linearChannel(green) + 0.0722 * linearChannel(blue);
}

function contrast(foreground: Rgb, background: Rgb) {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + 0.05) / (dark + 0.05);
}

describe('semantic theme contrast', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/assets/index.css'), 'utf8');

  const LIGHT_CANVAS: Rgb = [237, 237, 234];
  const LIGHT_SURFACE: Rgb = [255, 255, 255];
  const DARK_CANVAS: Rgb = [14, 15, 17];
  const DARK_SURFACE: Rgb = [23, 25, 28];

  it.each([
    ['Light primary', [22, 23, 26], LIGHT_CANVAS],
    ['Light secondary', [70, 74, 81], LIGHT_CANVAS],
    ['Light tertiary', [88, 93, 101], LIGHT_CANVAS],
    ['Dark primary', [236, 237, 238], DARK_CANVAS],
    ['Dark secondary', [180, 185, 192], DARK_CANVAS],
    ['Dark tertiary', [154, 160, 168], DARK_CANVAS],
  ] as Array<[string, Rgb, Rgb]>)('%s text meets WCAG AA on the canvas', (_label, text, canvas) => {
    expect(contrast(text, canvas)).toBeGreaterThanOrEqual(4.5);
  });

  // Tiles and rows sit on the surface, one step lighter than the dark canvas.
  it.each([
    ['Light secondary', [70, 74, 81], LIGHT_SURFACE],
    ['Light tertiary', [88, 93, 101], LIGHT_SURFACE],
    ['Dark secondary', [180, 185, 192], DARK_SURFACE],
    ['Dark tertiary', [154, 160, 168], DARK_SURFACE],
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
    ['dark cover', [126, 224, 210], [16, 42, 40]],
    ['light cover', [13, 98, 88], [230, 247, 245]],
  ] as Array<[string, Rgb, Rgb]>)('the %s tile status text meets WCAG AA', (_label, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  // An outlined tile that is on keeps the neutral surface: its status (and,
  // on a light page, its icon) takes the tone's text colour on it.
  it.each([
    ['dark', [23, 25, 28], [[226, 192, 122], [143, 217, 163], [156, 199, 255], [255, 182, 144], [201, 184, 255], [126, 224, 210]]],
    ['light', [255, 255, 255], [[122, 79, 0], [30, 107, 50], [31, 95, 209], [166, 66, 26], [91, 63, 196], [13, 98, 88]]],
  ] as Array<[string, Rgb, Rgb[]]>)('an outlined %s tile’s status text meets WCAG AA on the plain tile', (_label, surface, texts) => {
    for (const text of texts) expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the audited semantic colors in the global theme contract', () => {
    expect(css).toContain('--ui-bg-canvas: #ededea');
    expect(css).toContain('--ui-text-primary: #16171a');
    expect(css).toContain('--ui-text-secondary: #464a51');
    expect(css).toContain('--ui-text-tertiary: #585d65');
    expect(css).toContain('--ui-bg-canvas: #0e0f11');
    expect(css).toContain('--ui-text-primary: #ecedee');
    expect(css).toContain('--ui-text-secondary: #b4b9c0');
    expect(css).toContain('--ui-text-tertiary: #9aa0a8');
    expect(css).toContain('--ui-tone-light-text: #7a4f00');
    expect(css).toContain('--ui-tone-power-text: #1e6b32');
  });
});
