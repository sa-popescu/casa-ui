import type { TranslationKey } from '../../../i18n/translations';
import type {
  HouseMode,
  HouseModeActionKind,
  HouseModeAction,
  HouseModeHvacMode,
  HouseModeScope,
  TargetedAction,
} from '../../../services/houseModes';

/**
 * House modes in words: what an action does ("Stinge toate luminile"), when a
 * mode starts by itself, and the one-line summary of a mode. Pure, so the
 * wording is tested without rendering the editor.
 */

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export type HouseModeNames = {
  area: (areaId: string) => string;
  entity: (entityId: string) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
};

// Names listed before the rest is counted ("Hol, Dormitor, Birou +2").
const LISTED_NAMES = 3;

export const HOUSE_MODE_KIND_LABEL_KEYS: Record<HouseModeActionKind, TranslationKey> = {
  lights: 'houseModes.kind.lights',
  climate: 'houseModes.kind.climate',
  covers: 'houseModes.kind.covers',
  media: 'houseModes.kind.media',
  locks: 'houseModes.kind.locks',
  run: 'houseModes.kind.run',
};

export const HOUSE_MODE_HVAC_LABEL_KEYS: Record<HouseModeHvacMode, TranslationKey> = {
  off: 'houseModes.hvac.off',
  heat: 'houseModes.hvac.heat',
  cool: 'houseModes.hvac.cool',
  heat_cool: 'houseModes.hvac.heat_cool',
  auto: 'houseModes.hvac.auto',
  dry: 'houseModes.hvac.dry',
  fan_only: 'houseModes.hvac.fan_only',
};

export const HOUSE_MODE_SCOPE_LABEL_KEYS: Record<HouseModeScope, TranslationKey> = {
  all: 'houseModes.scope.all',
  areas: 'houseModes.scope.areas',
  entities: 'houseModes.scope.entities',
};

const TARGET_KEYS: Record<TargetedAction['kind'], { all: TranslationKey; areas: TranslationKey }> = {
  lights: { all: 'houseModes.target.lightsAll', areas: 'houseModes.target.lightsIn' },
  climate: { all: 'houseModes.target.climateAll', areas: 'houseModes.target.climateIn' },
  covers: { all: 'houseModes.target.coversAll', areas: 'houseModes.target.coversIn' },
  media: { all: 'houseModes.target.mediaAll', areas: 'houseModes.target.mediaIn' },
  locks: { all: 'houseModes.target.locksAll', areas: 'houseModes.target.locksIn' },
};

export function listNames(names: readonly string[], t: Translate) {
  const listed = names.slice(0, LISTED_NAMES).join(', ');
  const hidden = names.length - LISTED_NAMES;
  return hidden > 0 ? t('houseModes.target.more', { names: listed, count: hidden }) : listed;
}

function targetText(action: TargetedAction, names: HouseModeNames, t: Translate) {
  if (action.scope === 'all') return t(TARGET_KEYS[action.kind].all);
  if (action.scope === 'areas') {
    return t(TARGET_KEYS[action.kind].areas, { rooms: listNames(action.targets.map(names.area), t) });
  }
  return listNames(action.targets.map(names.entity), t);
}

export function formatModeTemperature(value: number, names: Pick<HouseModeNames, 'formatNumber'>) {
  return `${names.formatNumber(value, { maximumFractionDigits: 1 })}°`;
}

/** One action as a sentence, for the mode's summary and the member's view. */
export function describeHouseModeAction(action: HouseModeAction, names: HouseModeNames, t: Translate): string {
  if (action.kind === 'run') {
    const name = action.entity ? names.entity(action.entity) : t('houseModes.describe.nothingChosen');
    return action.entity.startsWith('script.')
      ? t('houseModes.describe.script', { name })
      : t('houseModes.describe.scene', { name });
  }
  const target = targetText(action, names, t);
  switch (action.kind) {
    case 'lights':
      if (action.power === 'off') return t('houseModes.describe.lightsOff', { target });
      return action.brightness === null
        ? t('houseModes.describe.lightsOn', { target })
        : t('houseModes.describe.lightsOnAt', { target, brightness: action.brightness });
    case 'climate': {
      if (action.hvac_mode === 'off') return t('houseModes.describe.climateOff', { target });
      const settings = [
        action.hvac_mode ? t(HOUSE_MODE_HVAC_LABEL_KEYS[action.hvac_mode]) : null,
        action.temperature !== null ? formatModeTemperature(action.temperature, names) : null,
      ].filter(Boolean).join(', ');
      return t('houseModes.describe.climateSet', { target, settings });
    }
    case 'covers':
      return t(action.position === 'open' ? 'houseModes.describe.coversOpen' : 'houseModes.describe.coversClose', { target });
    case 'media':
      return t(action.command === 'pause' ? 'houseModes.describe.mediaPause' : 'houseModes.describe.mediaOff', { target });
    case 'locks':
      // An unlock an older release saved: shown, never run.
      return t(action.command === 'lock' ? 'houseModes.describe.locksLock' : 'houseModes.describe.locksUnlockSkipped', { target });
    default:
      return '';
  }
}

const SUN_KEYS: Record<'sunset' | 'sunrise', { at: TranslationKey; after: TranslationKey; before: TranslationKey }> = {
  sunset: { at: 'houseModes.when.atSunset', after: 'houseModes.when.afterSunset', before: 'houseModes.when.beforeSunset' },
  sunrise: { at: 'houseModes.when.atSunrise', after: 'houseModes.when.afterSunrise', before: 'houseModes.when.beforeSunrise' },
};

/** When a mode starts by itself, one line per trigger; empty when it never does. */
export function describeHouseModeTriggers(mode: HouseMode, modeNames: (modeId: string) => string, t: Translate): string[] {
  const { away, arrive, time, sun, from_modes: fromModes } = mode.triggers;
  const lines: string[] = [];
  if (away) {
    lines.push(away.minutes === 0 ? t('houseModes.when.awayNow') : t('houseModes.when.away', { count: away.minutes }));
  }
  if (arrive) lines.push(t('houseModes.when.arrive'));
  if (time) lines.push(t('houseModes.when.time', { time }));
  if (sun) {
    const keys = SUN_KEYS[sun.event];
    if (sun.offset === 0) lines.push(t(keys.at));
    else if (sun.offset > 0) lines.push(t(keys.after, { count: sun.offset }));
    else lines.push(t(keys.before, { count: -sun.offset }));
  }
  if (lines.length > 0 && fromModes.length > 0) {
    lines.push(t('houseModes.when.fromModes', { names: fromModes.map(modeNames).join(', ') }));
  }
  return lines;
}

/** "3 acțiuni · pornește singur", for the list of modes. */
export function houseModeSummary(mode: HouseMode, t: Translate) {
  const actions = mode.actions.length === 0
    ? t('houseModes.summary.noActions')
    : t('houseModes.summary.actions', { count: mode.actions.length });
  const { away, arrive, time, sun } = mode.triggers;
  return away || arrive || time || sun ? `${actions} · ${t('houseModes.summary.automatic')}` : actions;
}
