import type { MoonView } from './moonPhase';
import { sceneInk, type SceneKind, type WeatherSceneSpec } from './sceneModel';

/**
 * What each scene draws: the sky's three colours (top, middle, horizon), the
 * sun or the moon and stars, a layer of clouds, and what falls. Data only, so
 * a scene is tuned here without touching the drawing code. The values were
 * chosen with Andrei on the mockups of November 2026.
 */

export type CloudLayerDef = {
  /** Below this density there is no cloud: high is a few clouds, low an overcast sky. */
  coverage: number;
  light: string;
  shadow: string;
  alpha: number;
  /** How much darker the thick parts are (rain clouds have a dark base). */
  darkness: number;
};

export type RainDef = {
  count: number;
  speed: number;
  /** The slant, in radians. */
  angle: number;
  /** "r, g, b" of the streaks. */
  color: string;
  length: number;
  alpha: number;
  /** How thick the curtain of rain towards the horizon is. */
  veil: number;
  /** Drops on the glass, how big, and how many run down at once and how often. */
  glass: number;
  beadScale: number;
  sliders: number;
  slideEvery: readonly [number, number];
};

export type SceneDef = {
  sky: readonly [string, string, string];
  sun?: 'full' | 'soft';
  moon?: boolean;
  /** The moon's phase and side (moonPhase.ts); a full moon without it. */
  moonView?: MoonView;
  /** How many stars, 1 for a clear night. */
  stars?: number;
  clouds?: CloudLayerDef;
  /** How fast the clouds run, 1 for a calm day. */
  wind?: number;
  lightning?: boolean;
  rain?: RainDef;
  snow?: { count: number };
  fog?: { color: string; alpha: number };
};

function layer(coverage: number, light: string, shadow: string, alpha: number, darkness: number): CloudLayerDef {
  return { coverage, light, shadow, alpha, darkness };
}

const RAIN: Omit<RainDef, 'color'> = {
  count: 420, speed: 1.25, angle: 0.12, length: 1.25, alpha: 1.7, veil: 0.22,
  glass: 75, beadScale: 1, sliders: 5, slideEvery: [0.8, 2.4],
};
const STORM_RAIN: Omit<RainDef, 'color'> = {
  count: 900, speed: 1.6, angle: 0.24, length: 1.5, alpha: 2, veil: 0.32,
  glass: 120, beadScale: 1.25, sliders: 8, slideEvery: [0.3, 1.1],
};

type DayNight = { day: SceneDef; night: SceneDef };

const BASE: Readonly<Record<SceneKind, DayNight>> = {
  clear: {
    day: { sky: ['#2a6fc9', '#5d9de0', '#a8cdee'], sun: 'full', clouds: layer(0.74, '#ffffff', '#dbe5f0', 0.7, 0.2) },
    night: { sky: ['#050a1a', '#0d1836', '#1e2c55'], stars: 1, moon: true },
  },
  partly: {
    day: { sky: ['#3f78c0', '#7aa8dc', '#c3d8ec'], sun: 'soft', clouds: layer(0.5, '#ffffff', '#c3cdd9', 0.92, 0.35) },
    night: { sky: ['#070d22', '#121c3d', '#26345a'], stars: 0.6, moon: true, clouds: layer(0.5, '#4d5774', '#1b2033', 0.9, 0.4) },
  },
  cloudy: {
    day: { sky: ['#6b7685', '#8f99a6', '#b9c0c8'], clouds: layer(0.24, '#e8ebee', '#959ea8', 0.96, 0.6) },
    night: { sky: ['#12151b', '#1e232b', '#3b3633'], clouds: layer(0.22, '#3d4249', '#17191e', 0.95, 0.6) },
  },
  rain: {
    day: { sky: ['#4a5562', '#66717d', '#8e979f'], clouds: layer(0.16, '#b5bcc4', '#5b6470', 0.97, 0.85), rain: { ...RAIN, color: '205, 218, 236' } },
    night: { sky: ['#0d1117', '#1a2028', '#2c3239'], clouds: layer(0.16, '#30363f', '#11141a', 0.96, 0.85), rain: { ...RAIN, color: '165, 182, 205' } },
  },
  storm: {
    day: {
      sky: ['#262a33', '#3b404b', '#5f6670'], clouds: layer(0.1, '#7d8491', '#22262e', 0.98, 1),
      wind: 2.4, lightning: true, rain: { ...STORM_RAIN, color: '200, 212, 230' },
    },
    night: {
      sky: ['#08090e', '#14161e', '#262a33'], clouds: layer(0.1, '#2c2f39', '#0a0b10', 0.98, 1),
      wind: 2.4, lightning: true, rain: { ...STORM_RAIN, color: '160, 175, 200' },
    },
  },
  snow: {
    day: { sky: ['#9aa8b8', '#bcc6d1', '#dfe4ea'], clouds: layer(0.2, '#f5f7fa', '#bec7d1', 0.95, 0.4), snow: { count: 240 } },
    night: { sky: ['#151a22', '#262d38', '#434a55'], clouds: layer(0.2, '#5b6371', '#262b33', 0.92, 0.5), snow: { count: 240 } },
  },
  fog: {
    day: { sky: ['#aeb4ba', '#c8ccd0', '#e0e2e4'], fog: { color: '#ffffff', alpha: 0.75 } },
    night: { sky: ['#16181c', '#262a30', '#3d4148'], fog: { color: '#9aa2ae', alpha: 0.4 } },
  },
};

function scaleRain(rain: RainDef, intensity: WeatherSceneSpec['intensity']): RainDef {
  if (intensity === 'light') {
    return {
      ...rain,
      count: Math.round(rain.count * 0.55),
      alpha: rain.alpha * 0.85,
      veil: rain.veil * 0.7,
      glass: Math.round(rain.glass * 0.6),
      sliders: Math.max(1, rain.sliders - 2),
    };
  }
  if (intensity === 'heavy') {
    return {
      ...rain,
      count: Math.round(rain.count * 1.4),
      speed: rain.speed * 1.1,
      veil: rain.veil * 1.25,
      glass: Math.round(rain.glass * 1.3),
      sliders: rain.sliders + 2,
    };
  }
  return rain;
}

/** What to draw for a scene. */
export function sceneDef(spec: WeatherSceneSpec): SceneDef {
  const base = BASE[spec.kind][spec.night ? 'night' : 'day'];
  const def: SceneDef = { ...base };
  if (def.rain) {
    def.rain = scaleRain(def.rain, spec.intensity);
    if (spec.windy) def.rain = { ...def.rain, angle: def.rain.angle + 0.06 };
  }
  if (def.snow && spec.intensity !== 'normal') {
    def.snow = { count: Math.round(def.snow.count * (spec.intensity === 'heavy' ? 1.5 : 0.6)) };
  }
  if (spec.windy) def.wind = Math.max(def.wind ?? 1, 2);
  if (def.moon && spec.moon) def.moonView = spec.moon;
  return def;
}

/** The sky behind the canvas, drawn at once while the drawing code loads. */
export function skyGradient(def: SceneDef): string {
  return `linear-gradient(180deg, ${def.sky[0]} 0%, ${def.sky[1]} 50%, ${def.sky[2]} 100%)`;
}

// The scene's own accent, for the few marks drawn on it (the forecast line,
// the chances of rain); the app's accent stays what it is.
const ACCENTS: Readonly<Record<SceneKind, string>> = {
  clear: '#ffcf6b',
  partly: '#ffcf6b',
  cloudy: '#cfe0ff',
  rain: '#7fe3f2',
  storm: '#c9bfff',
  snow: '#bfe3ff',
  fog: '#d3dbe6',
};
const ACCENTS_ON_BRIGHT: Readonly<Partial<Record<SceneKind, string>>> = { snow: '#1f5fbf', fog: '#44546a' };

export function sceneAccent(spec: Pick<WeatherSceneSpec, 'kind' | 'night'>): string {
  return sceneInk(spec) === 'dark' ? ACCENTS_ON_BRIGHT[spec.kind] ?? '#1f5fbf' : ACCENTS[spec.kind];
}
