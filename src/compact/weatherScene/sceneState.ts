import { cloudTexture, createRng, smoothstep, type CanvasFactory, type Rng } from './noise';
import type { SceneDef } from './sceneDefs';
import { beadSprite, flakeSprite, streakSprite } from './sprites';

/**
 * Everything a scene moves from frame to frame: its cloud layers, the
 * raindrops, the drops on the glass, the snowflakes, the stars and the
 * lightning. Built once per scene and size; the draw*.ts files change it.
 */

export type Point = readonly [number, number];

export type CloudLayer = { texture: HTMLCanvasElement; width: number; height: number; y: number; speed: number };

/** A raindrop in the frame turned by the wind, where every drop falls straight down. */
export type Drop = { x: number; y: number; z: number; bin: 0 | 1 | 2; length: number; speed: number };
export type Bead = { x: number; y: number; r: number; age: number; life: number };
export type Slider = { x: number; y: number; last: number; r: number; speed: number; wobble: number };
export type Flake = { x: number; y: number; z: number; r: number; speed: number; sway: number; phase: number };
export type Star = { x: number; y: number; size: number; alpha: number; twinkle: number; phase: number };
export type Bolt = { x: number; main: Point[]; branches: Point[][] };

export type Lightning = { flash: number; bolt: Bolt | null; boltX: number; age: number; nextStrike: number };

export type SceneState = {
  def: SceneDef;
  width: number;
  height: number;
  rand: Rng;
  layers: CloudLayer[];
  fog: CloudLayer[];
  drops: Drop[];
  /** Half the diagonal and a margin: the turned frame the drops fall through. */
  rainRadius: number;
  streak: HTMLCanvasElement | null;
  beads: Bead[];
  sliders: Slider[];
  trail: Bead[];
  nextSlide: number;
  bead: HTMLCanvasElement | null;
  flakes: Flake[];
  flake: HTMLCanvasElement | null;
  stars: Star[];
  lightning: Lightning;
};

export type BuildOptions = {
  factory: CanvasFactory;
  /** Drops on the glass when it rains. */
  glass: boolean;
  /** From 1 down: fewer drops, flakes and stars on a device that cannot keep up. */
  quality: number;
  seed?: number;
};

// Most drops far away (slow, short, faint), fewer close.
const DROP_LENGTHS = [11, 18, 28] as const;
const DROP_SPEEDS = [190, 310, 470] as const;

export function newDrop(scene: Pick<SceneState, 'def' | 'rand' | 'rainRadius'>, z: number, anywhere: boolean): Drop {
  const rain = scene.def.rain;
  const rand = scene.rand;
  const radius = scene.rainRadius;
  const bin: Drop['bin'] = z < 0.5 ? 0 : z < 0.84 ? 1 : 2;
  return {
    x: (rand() * 2 - 1) * radius,
    y: anywhere ? (rand() * 2 - 1) * radius : -radius - rand() * radius * 0.4,
    z,
    bin,
    length: DROP_LENGTHS[bin] * (rain?.length ?? 1) * (0.8 + rand() * 0.4),
    speed: DROP_SPEEDS[bin] * (rain?.speed ?? 1) * (0.85 + rand() * 0.3),
  };
}

/** A drop on the glass, which appears, stays a while and dries. */
export function newBead(scene: Pick<SceneState, 'def' | 'rand' | 'width' | 'height'>): Bead {
  const rand = scene.rand;
  return {
    x: rand() * scene.width,
    y: rand() * scene.height,
    r: (1.1 + Math.pow(rand(), 2.2) * 3.8) * (scene.def.rain?.beadScale ?? 1),
    age: 0,
    life: 6 + rand() * 16,
  };
}

function cloudLayers(def: SceneDef, width: number, height: number, factory: CanvasFactory): CloudLayer[] {
  const clouds = def.clouds;
  if (!clouds) return [];
  const wind = def.wind ?? 1;
  const mask = (y: number) => 1 - smoothstep(0.55, 0.97, y);
  const far = cloudTexture(
    factory,
    { ...clouds, coverage: Math.min(0.95, clouds.coverage + 0.06), alpha: clouds.alpha * 0.75, darkness: clouds.darkness * 0.7 },
    { seed: 11, width: 384, height: 128, cellsX: 5, cellsY: 2, mask },
  );
  const near = cloudTexture(factory, clouds, { seed: 23, width: 384, height: 128, cellsX: 4, cellsY: 2, mask });
  const layers: CloudLayer[] = [];
  if (far) layers.push({ texture: far, width: width * 1.7, height: height * 0.8, y: 0, speed: 5 * wind });
  if (near) layers.push({ texture: near, width: width * 2.3, height: height * 0.95, y: -height * 0.04, speed: 11 * wind });
  return layers;
}

function fogLayers(def: SceneDef, width: number, height: number, factory: CanvasFactory): CloudLayer[] {
  const fog = def.fog;
  if (!fog) return [];
  const mask = (y: number) => smoothstep(0.05, 0.45, y);
  const look = { coverage: 0.3, light: fog.color, shadow: fog.color, alpha: 1, darkness: 0 };
  const first = cloudTexture(factory, look, { seed: 41, width: 384, height: 96, cellsX: 3, cellsY: 1, mask });
  const second = cloudTexture(factory, look, { seed: 53, width: 384, height: 96, cellsX: 4, cellsY: 1, mask });
  const layers: CloudLayer[] = [];
  if (first) layers.push({ texture: first, width: width * 1.6, height: height * 0.85, y: height * 0.15, speed: 7 });
  if (second) layers.push({ texture: second, width: width * 2.1, height: height * 0.7, y: height * 0.3, speed: 13 });
  return layers;
}

export function buildScene(def: SceneDef, width: number, height: number, options: BuildOptions): SceneState {
  const { factory, quality } = options;
  const rand = createRng(options.seed ?? 97);
  const scene: SceneState = {
    def,
    width,
    height,
    rand,
    layers: cloudLayers(def, width, height, factory),
    fog: fogLayers(def, width, height, factory),
    drops: [],
    rainRadius: Math.sqrt(width * width + height * height) / 2 + 40,
    streak: null,
    beads: [],
    sliders: [],
    trail: [],
    nextSlide: 1 + rand() * 2,
    bead: null,
    flakes: [],
    flake: null,
    stars: [],
    lightning: { flash: 0, bolt: null, boltX: width / 2, age: -1, nextStrike: 1.5 + rand() * 2.5 },
  };

  if (def.rain) {
    const count = Math.round(def.rain.count * quality);
    for (let index = 0; index < count; index += 1) scene.drops.push(newDrop(scene, rand(), true));
    scene.streak = streakSprite(factory, def.rain.color);
    if (options.glass) {
      const beads = Math.round(def.rain.glass * Math.max(0.5, quality));
      for (let index = 0; index < beads; index += 1) {
        const bead = newBead(scene);
        bead.age = rand() * bead.life;
        scene.beads.push(bead);
      }
      scene.bead = beadSprite(factory);
    }
  }
  if (def.snow) {
    const count = Math.round(def.snow.count * quality);
    for (let index = 0; index < count; index += 1) {
      const z = rand();
      scene.flakes.push({ x: rand() * width, y: rand() * height, z, r: 0.8 + z * 2.6, speed: 18 + z * 60, sway: 6 + z * 22, phase: rand() * Math.PI * 2 });
    }
    scene.flake = flakeSprite(factory);
  }
  if (def.stars) {
    const count = Math.round(170 * def.stars * quality);
    for (let index = 0; index < count; index += 1) {
      scene.stars.push({
        x: rand() * width,
        y: rand() * height * 0.72,
        size: 0.5 + rand() * 1.2,
        alpha: 0.35 + rand() * 0.65,
        twinkle: 0.5 + rand() * 2.5,
        phase: rand() * Math.PI * 2,
      });
    }
  }
  return scene;
}
