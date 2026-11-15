import type { WeatherForecastEntry } from '../../../types/ha';

/**
 * One line about what the next hours bring, for Home's hero: the rain that
 * stops or starts, snow, a storm on its way, the sky clearing, a big drop in
 * temperature. Read only from the hourly forecast the service gives; nothing
 * is estimated, and with nothing worth saying there is no line.
 */

export type ForecastInsight =
  | { kind: 'rainStops' | 'snowStops' | 'clearsUp' | 'stormFrom'; at: Date }
  | { kind: 'rainFrom' | 'snowFrom'; at: Date; chance?: number }
  | { kind: 'rainContinues' | 'snowContinues' }
  | { kind: 'cooling'; at: Date; temperature: number };

type Sky = 'clear' | 'cloudy' | 'rain' | 'snow' | 'storm';

const SKIES: Readonly<Record<string, Sky>> = {
  sunny: 'clear',
  'clear-night': 'clear',
  partlycloudy: 'clear',
  cloudy: 'cloudy',
  fog: 'cloudy',
  windy: 'cloudy',
  'windy-variant': 'cloudy',
  rainy: 'rain',
  pouring: 'rain',
  hail: 'rain',
  lightning: 'storm',
  'lightning-rainy': 'storm',
  exceptional: 'storm',
  snowy: 'snow',
  'snowy-rainy': 'snow',
};

const HOUR_MS = 60 * 60 * 1000;
// How far ahead the line looks, and how much colder counts as "much".
const LOOK_AHEAD_HOURS = 12;
const CLEARING_HOURS = 8;
const COOLING_DEGREES = 7;
// A chance of rain from which an hour counts as wet, and under which as dry.
const WET_CHANCE = 60;
const DRY_CHANCE = 30;

type Hour = { at: Date; sky?: Sky; chance?: number; temperature?: number; precipitation?: number };

function hoursFrom(hourly: readonly WeatherForecastEntry[] | null | undefined): Hour[] {
  return (hourly ?? []).flatMap((entry) => {
    const time = entry.datetime ? new Date(entry.datetime).getTime() : Number.NaN;
    if (!Number.isFinite(time)) return [];
    return [{
      at: new Date(time),
      sky: entry.condition ? SKIES[entry.condition] : undefined,
      chance: entry.precipitationProbability,
      temperature: entry.temperature,
      precipitation: entry.precipitation,
    }];
  });
}

const isWet = (hour: Hour) => hour.sky === 'rain' || hour.sky === 'snow' || hour.sky === 'storm' || (hour.chance ?? 0) >= WET_CHANCE;
const isDry = (hour: Hour) => hour.sky !== undefined && !isWet(hour) && (hour.chance === undefined || hour.chance < DRY_CHANCE);

/** The precipitation of the hour under way, in mm, when the forecast gives it. */
export function precipitationNow(hourly: readonly WeatherForecastEntry[] | null | undefined, now: Date = new Date()): number | undefined {
  const hour = hoursFrom(hourly).find((entry) => entry.at.getTime() <= now.getTime() && entry.at.getTime() + HOUR_MS > now.getTime());
  return hour?.precipitation;
}

export function describeForecastInsight({
  condition,
  hourly,
  temperature,
  toDisplay = (value) => value,
  now = new Date(),
}: {
  condition: string | undefined;
  hourly: readonly WeatherForecastEntry[] | null | undefined;
  /** The temperature now, in the unit shown. */
  temperature?: number;
  /** The forecast's temperatures in the unit shown. */
  toDisplay?: (value: number) => number;
  now?: Date;
}): ForecastInsight | null {
  const sky = condition ? SKIES[condition] : undefined;
  const next = hoursFrom(hourly)
    .filter((hour) => hour.at.getTime() > now.getTime())
    .slice(0, LOOK_AHEAD_HOURS);
  if (next.length === 0) return null;

  if (sky === 'rain' || sky === 'storm' || sky === 'snow') {
    const snow = sky === 'snow';
    const stops = next.find(isDry);
    if (stops) return { kind: snow ? 'snowStops' : 'rainStops', at: stops.at };
    return next.length >= 3 ? { kind: snow ? 'snowContinues' : 'rainContinues' } : null;
  }

  const wet = next.find(isWet);
  if (wet) {
    if (wet.sky === 'storm') return { kind: 'stormFrom', at: wet.at };
    return { kind: wet.sky === 'snow' ? 'snowFrom' : 'rainFrom', at: wet.at, ...(wet.chance !== undefined ? { chance: wet.chance } : {}) };
  }

  if (sky === 'cloudy') {
    const clear = next.slice(0, CLEARING_HOURS).find((hour) => hour.sky === 'clear');
    if (clear) return { kind: 'clearsUp', at: clear.at };
  }

  if (temperature !== undefined) {
    let coldest: Hour | undefined;
    for (const hour of next) {
      if (hour.temperature === undefined) continue;
      if (!coldest || toDisplay(hour.temperature) < toDisplay(coldest.temperature ?? Infinity)) coldest = hour;
    }
    if (coldest?.temperature !== undefined) {
      const value = toDisplay(coldest.temperature);
      if (temperature - value >= COOLING_DEGREES) return { kind: 'cooling', at: coldest.at, temperature: value };
    }
  }
  return null;
}
