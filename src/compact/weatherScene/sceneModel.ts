/**
 * Which weather scene to draw behind Home's hero and the wall tablet's
 * screensaver: Home Assistant's condition, and whether the sun is down,
 * gathered into seven scenes, with how hard it rains and whether the wind
 * blows. Pure, so it is tested without a canvas; sceneDefs.ts turns a scene
 * into what is drawn.
 */

export const SCENE_KINDS = ['clear', 'partly', 'cloudy', 'rain', 'storm', 'snow', 'fog'] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];
export type SceneIntensity = 'light' | 'normal' | 'heavy';

export type WeatherSceneSpec = {
  kind: SceneKind;
  night: boolean;
  intensity: SceneIntensity;
  windy: boolean;
};

type ConditionScene = { kind: SceneKind; intensity?: SceneIntensity; windy?: boolean; night?: boolean };

// Home Assistant's weather conditions. A dry thunderstorm rains a little,
// hail comes with a storm, sleet falls as light snow.
const CONDITION_SCENES: Readonly<Record<string, ConditionScene>> = {
  sunny: { kind: 'clear' },
  'clear-night': { kind: 'clear', night: true },
  partlycloudy: { kind: 'partly' },
  cloudy: { kind: 'cloudy' },
  windy: { kind: 'partly', windy: true },
  'windy-variant': { kind: 'cloudy', windy: true },
  fog: { kind: 'fog' },
  rainy: { kind: 'rain' },
  pouring: { kind: 'rain', intensity: 'heavy' },
  lightning: { kind: 'storm', intensity: 'light' },
  'lightning-rainy': { kind: 'storm' },
  hail: { kind: 'storm', intensity: 'heavy' },
  snowy: { kind: 'snow' },
  'snowy-rainy': { kind: 'snow', intensity: 'light' },
  exceptional: { kind: 'storm' },
};

// From this wind (km/h) the clouds run and the rain slants more.
const WINDY_KMH = 35;
// Rain in the hour under way (mm): under the first it is light, from the
// second on it is heavy.
const LIGHT_PRECIPITATION_MM = 0.5;
const HEAVY_PRECIPITATION_MM = 4;

/** A wind speed in the unit Home Assistant gives, in km/h. */
export function toKmh(speed: number, unit: string | undefined): number {
  switch ((unit ?? 'km/h').trim().toLowerCase()) {
    case 'm/s':
      return speed * 3.6;
    case 'mph':
      return speed * 1.609344;
    case 'kn':
    case 'kt':
    case 'knots':
      return speed * 1.852;
    case 'ft/s':
      return speed * 1.09728;
    default:
      return speed;
  }
}

export type SceneReadings = {
  /** The precipitation forecast for the hour under way, in mm. */
  precipitation?: number;
  windSpeed?: number;
  windUnit?: string;
};

function finite(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The scene for a condition, or null for one Casa UI does not know. */
export function sceneFor(condition: string | undefined, night: boolean, readings: SceneReadings = {}): WeatherSceneSpec | null {
  const base = condition ? CONDITION_SCENES[condition] : undefined;
  if (!base) return null;
  let intensity: SceneIntensity = base.intensity ?? 'normal';
  const wet = base.kind === 'rain' || base.kind === 'storm';
  if (wet && finite(readings.precipitation)) {
    if (readings.precipitation >= HEAVY_PRECIPITATION_MM) intensity = 'heavy';
    else if (readings.precipitation < LIGHT_PRECIPITATION_MM && base.intensity !== 'heavy') intensity = 'light';
  }
  const windKmh = finite(readings.windSpeed) ? toKmh(readings.windSpeed, readings.windUnit) : 0;
  return {
    kind: base.kind,
    night: base.night ?? night,
    intensity,
    windy: Boolean(base.windy) || windKmh >= WINDY_KMH,
  };
}

/** The colour of the text over a scene: white, or dark on the two bright day skies. */
export function sceneInk(spec: Pick<WeatherSceneSpec, 'kind' | 'night'>): 'light' | 'dark' {
  return !spec.night && (spec.kind === 'snow' || spec.kind === 'fog') ? 'dark' : 'light';
}

/** One string per scene that draws differently, to know when to start again. */
export function sceneKey(spec: WeatherSceneSpec): string {
  return `${spec.kind}-${spec.night ? 'night' : 'day'}-${spec.intensity}${spec.windy ? '-windy' : ''}`;
}
