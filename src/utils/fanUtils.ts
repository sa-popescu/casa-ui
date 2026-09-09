import { DEFAULT_LOCALE, translateForLocale, type AppLocale } from '../i18n/I18nProvider';
import type { TranslationKey } from '../i18n/translations';
import type { MockEntityState } from '../types/ha';

/**
 * Home Assistant's `FanEntityFeature` bit flags, verbatim.
 *
 * Unlike `coverUtils`, none of the predicates below fall back to "assume the
 * feature exists when supported_features is absent". A fan advertises exactly
 * what it can do, and a control the entity did not declare must not appear:
 * the ceiling fan this was built for declares 61, which is every flag except
 * OSCILLATE, and no oscillation control may reach the screen because of a
 * lenient default. The one exception is the on/off pair, explained on
 * `fanSupportsToggle`.
 */
export const FAN_FEATURE_SET_SPEED = 1;
export const FAN_FEATURE_OSCILLATE = 2;
export const FAN_FEATURE_DIRECTION = 4;
export const FAN_FEATURE_PRESET_MODE = 8;
export const FAN_FEATURE_TURN_OFF = 16;
export const FAN_FEATURE_TURN_ON = 32;

export type NormalizedFanState = 'on' | 'off' | 'unavailable' | 'unknown';
export type FanDirection = 'forward' | 'reverse';

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toTrimmedString(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function clampFanPercentage(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function normalizeFanState(value: string | undefined): NormalizedFanState {
  const normalized = (value ?? '').trim().toLowerCase();
  if (!normalized) return 'unknown';
  if (normalized === 'on' || normalized === 'true') return 'on'; // i18n-audit-ignore: matches Home Assistant's own state values
  if (normalized === 'off' || normalized === 'false') return 'off'; // i18n-audit-ignore: matches Home Assistant's own state values
  if (normalized === 'unavailable' || normalized === 'offline') return 'unavailable'; // i18n-audit-ignore: matches Home Assistant's own state values
  return 'unknown';
}

const FAN_STATE_KEYS: Record<NormalizedFanState, TranslationKey> = {
  on: 'controls.fan.state.on',
  off: 'controls.fan.state.off',
  unavailable: 'controls.fan.state.unavailable',
  unknown: 'controls.fan.state.unknown',
};

export function translateFanState(state: NormalizedFanState, locale: AppLocale = DEFAULT_LOCALE) {
  return translateForLocale(locale, FAN_STATE_KEYS[state] ?? 'controls.fan.state.unknown');
}

export function resolveFanSupportedFeatures(entity: MockEntityState | undefined) {
  if (typeof entity?.supportedFeatures === 'number' && Number.isFinite(entity.supportedFeatures)) {
    return Math.round(entity.supportedFeatures);
  }
  const rawFeatures = toFiniteNumber(entity?.rawAttributes?.supported_features);
  return rawFeatures !== undefined ? Math.round(rawFeatures) : undefined;
}

function hasFeature(supportedFeatures: number | undefined, bit: number) {
  return typeof supportedFeatures === 'number' && (supportedFeatures & bit) !== 0;
}

/**
 * Whether a plain on/off command may be offered.
 *
 * TURN_ON and TURN_OFF only became explicit flags in Home Assistant 2024.8, so
 * an integration that predates them declares neither while still accepting
 * `fan.turn_on`. Two cases therefore read as "yes": the flag is present, or the
 * entity declares no on/off flag at all. An entity that declares one of the two
 * and not the other is taken at its word.
 */
export function fanSupportsTurnOn(supportedFeatures: number | undefined) {
  if (supportedFeatures === undefined) return true;
  if (!hasFeature(supportedFeatures, FAN_FEATURE_TURN_ON | FAN_FEATURE_TURN_OFF)) return true;
  return hasFeature(supportedFeatures, FAN_FEATURE_TURN_ON);
}

export function fanSupportsTurnOff(supportedFeatures: number | undefined) {
  if (supportedFeatures === undefined) return true;
  if (!hasFeature(supportedFeatures, FAN_FEATURE_TURN_ON | FAN_FEATURE_TURN_OFF)) return true;
  return hasFeature(supportedFeatures, FAN_FEATURE_TURN_OFF);
}

export function fanSupportsSetSpeed(supportedFeatures: number | undefined) {
  return hasFeature(supportedFeatures, FAN_FEATURE_SET_SPEED);
}

export function fanSupportsPresetMode(supportedFeatures: number | undefined) {
  return hasFeature(supportedFeatures, FAN_FEATURE_PRESET_MODE);
}

export function fanSupportsDirection(supportedFeatures: number | undefined) {
  return hasFeature(supportedFeatures, FAN_FEATURE_DIRECTION);
}

/**
 * OSCILLATE is bit 2. The ceiling fan in the bedroom reports 61, which is
 * 32+16+8+4+1: the bit is absent, this returns false, and no oscillation
 * control is rendered. That is a decision this function makes, not an accident
 * of the entity happening to omit an attribute.
 */
export function fanSupportsOscillate(supportedFeatures: number | undefined) {
  return hasFeature(supportedFeatures, FAN_FEATURE_OSCILLATE);
}

export function resolveFanPercentageAttribute(rawAttributes: Record<string, unknown> | undefined) {
  return toFiniteNumber(rawAttributes?.percentage);
}

export function resolveFanPercentageStep(rawAttributes: Record<string, unknown> | undefined) {
  const step = toFiniteNumber(rawAttributes?.percentage_step);
  return step !== undefined && step > 0 && step <= 100 ? step : undefined;
}

/**
 * How many discrete speeds the fan actually has.
 *
 * Home Assistant derives `percentage_step` as `100 / speed_count`, so the count
 * is the reciprocal. The bedroom fan reports 16.666666666666668 and therefore
 * has six speeds, which is why its control offers six positions instead of a
 * hundred-and-one. A fan that reports no step, or a step of 1, is a genuine
 * percentage fan and gets no detents.
 */
export function resolveFanSpeedCount(rawAttributes: Record<string, unknown> | undefined) {
  const step = resolveFanPercentageStep(rawAttributes);
  if (step === undefined) return undefined;
  const count = Math.round(100 / step);
  return count >= 1 && count <= 100 ? count : undefined;
}

/**
 * Which detent a measured percentage sits on.
 *
 * Mirrors Home Assistant's own `percentage_to_ordered_list_item`, which is
 * `ceil(percentage * count / 100)`. The bedroom fan reports 16 with six speeds:
 * ceil(0.96) is 1, so the card reads "speed 1 of 6" rather than rounding 16%
 * of a hundred-step range into nothing. Zero stays zero, which is off.
 */
export function fanPercentageToSpeed(percentage: number, speedCount: number) {
  if (!(speedCount >= 1)) return undefined;
  const safePercentage = clampFanPercentage(percentage);
  if (safePercentage <= 0) return 0;
  return Math.min(speedCount, Math.ceil((safePercentage * speedCount) / 100));
}

/**
 * The percentage to send for a given detent.
 *
 * Mirrors Home Assistant's `ordered_list_item_to_percentage`, which floors:
 * `(position * 100) // count`. Speed 1 of 6 is 16, not 17 — and 17 would map
 * back to speed 2 on the way in, so the fan would run one step faster than the
 * user asked. Sending the same integer Home Assistant would have reported also
 * means the confirmation can compare equal values.
 */
export function fanSpeedToPercentage(speed: number, speedCount: number) {
  if (!(speedCount >= 1)) return clampFanPercentage(speed);
  const safeSpeed = Math.max(0, Math.min(speedCount, Math.round(speed)));
  if (safeSpeed <= 0) return 0;
  return Math.min(100, Math.floor((safeSpeed * 100) / speedCount));
}

export function resolveFanPresetModes(rawAttributes: Record<string, unknown> | undefined): string[] {
  const value = rawAttributes?.preset_modes;
  if (!Array.isArray(value)) return [];
  // Preset names are Home Assistant's own data, so they are carried through
  // exactly as the entity spelled them and never translated.
  return value.flatMap((entry) => {
    const mode = toTrimmedString(entry);
    return mode ? [mode] : [];
  });
}

export function resolveFanPresetMode(
  entity: MockEntityState | undefined,
  rawAttributes: Record<string, unknown> | undefined,
) {
  return toTrimmedString(entity?.presetMode) ?? toTrimmedString(rawAttributes?.preset_mode);
}

export function resolveFanDirection(
  rawAttributes: Record<string, unknown> | undefined,
): FanDirection | undefined {
  const value = toTrimmedString(rawAttributes?.direction)?.toLowerCase();
  if (value === 'forward') return 'forward'; // i18n-audit-ignore: matches Home Assistant's own attribute values
  if (value === 'reverse') return 'reverse'; // i18n-audit-ignore: matches Home Assistant's own attribute values
  return undefined;
}

export function resolveFanOscillating(rawAttributes: Record<string, unknown> | undefined) {
  const value = rawAttributes?.oscillating;
  if (typeof value === 'boolean') return value;
  const text = toTrimmedString(value)?.toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return undefined;
}
