import type { CloudLayerDef } from './sceneDefs';

/**
 * The small maths of the weather scene: a seeded random number generator, so
 * a scene looks the same every time it is opened, and fractal value noise
 * that wraps around horizontally, so a cloud layer drifts forever without a
 * seam. Clouds and fog are drawn once into a small texture from this noise and
 * then only moved, which keeps each frame cheap.
 */

export type Rng = () => number;

/** mulberry32: small, fast and good enough for placing raindrops. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const LATTICE_WIDTH = 128;
const LATTICE_HEIGHT = 64;
const OCTAVES = 5;

/**
 * Fractal noise between 0 and 1 over x in [0, cellsX), which wraps: the
 * value at x and at x + cellsX is the same. y should stay under about 30.
 */
export function fractalNoise(seed: number, cellsX: number): (x: number, y: number) => number {
  const rand = createRng(seed);
  const values = new Float32Array(LATTICE_WIDTH * LATTICE_HEIGHT);
  for (let index = 0; index < values.length; index += 1) values[index] = rand();

  const lattice = (ix: number, iy: number, period: number) => {
    const wrapped = ((ix % period) + period) % period;
    return values[(iy & (LATTICE_HEIGHT - 1)) * LATTICE_WIDTH + (wrapped & (LATTICE_WIDTH - 1))] ?? 0;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number, period: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = ease(x - ix);
    const v = ease(y - iy);
    const a = lattice(ix, iy, period);
    const b = lattice(ix + 1, iy, period);
    const c = lattice(ix, iy + 1, period);
    const d = lattice(ix + 1, iy + 1, period);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (x, y) => {
    let sum = 0;
    let amplitude = 0.5;
    let norm = 0;
    let frequency = 1;
    for (let octave = 0; octave < OCTAVES; octave += 1) {
      sum += amplitude * noise(x * frequency, y * frequency + octave * 6, cellsX * frequency);
      norm += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return sum / norm;
  };
}

/** Makes a canvas to draw into, or null where there is none (a test, a server). */
export type CanvasFactory = (width: number, height: number) => HTMLCanvasElement | null;

export const createCanvas: CanvasFactory = (width, height) => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

export type TextureOptions = {
  seed: number;
  width: number;
  height: number;
  /** How many noise cells across and down: more is smaller clouds. */
  cellsX: number;
  cellsY: number;
  /** How much cloud there may be at a height (0 top, 1 bottom). */
  mask: (y: number) => number;
};

/**
 * One cloud or fog layer as a texture: denser noise is more cloud; the thick
 * parts take the shadow colour and the lower parts darken a little.
 */
export function cloudTexture(factory: CanvasFactory, layer: CloudLayerDef, options: TextureOptions): HTMLCanvasElement | null {
  const { width, height, cellsX, cellsY, mask } = options;
  const canvas = factory(width, height);
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return null;
  const density = fractalNoise(options.seed, cellsX);
  const image = context.createImageData(width, height);
  const light = hexToRgb(layer.light);
  const shadow = hexToRgb(layer.shadow);
  const span = 1.001 - layer.coverage;
  for (let py = 0; py < height; py += 1) {
    const y01 = py / Math.max(1, height - 1);
    const allowed = mask(y01);
    for (let px = 0; px < width; px += 1) {
      const offset = (py * width + px) * 4;
      // Spread around the middle, where value noise gathers.
      const d = Math.max(0, Math.min(1, (density((px / width) * cellsX, y01 * cellsY) - 0.5) * 1.8 + 0.5));
      const alpha = smoothstep(layer.coverage, layer.coverage + 0.2, d) * allowed;
      if (alpha <= 0.003) continue;
      const tone = Math.max(0, Math.min(1, ((d - layer.coverage) / span) * layer.darkness + y01 * 0.35));
      image.data[offset] = light[0] + (shadow[0] - light[0]) * tone;
      image.data[offset + 1] = light[1] + (shadow[1] - light[1]) * tone;
      image.data[offset + 2] = light[2] + (shadow[2] - light[2]) * tone;
      image.data[offset + 3] = Math.round(alpha * layer.alpha * 255);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
