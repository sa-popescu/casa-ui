import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import { DEFAULT_LOCALE, translateForLocale, type AppLocale } from '../../i18n/I18nProvider';
import {
  readCommandFeedback,
  type CommandFeedbackEntry,
} from '../dashboard/mainboard/commandFeedbackModel';
import {
  fanPercentageToSpeed,
  fanSupportsDirection,
  fanSupportsOscillate,
  fanSupportsPresetMode,
  fanSupportsSetSpeed,
  fanSupportsTurnOff,
  fanSupportsTurnOn,
  normalizeFanState,
  resolveFanDirection,
  resolveFanOscillating,
  resolveFanPercentageAttribute,
  resolveFanPercentageStep,
  resolveFanPresetMode,
  resolveFanPresetModes,
  resolveFanSpeedCount,
  resolveFanSupportedFeatures,
  translateFanState,
  type FanDirection,
  type NormalizedFanState,
} from '../../utils/fanUtils';

export type FanCardTone = 'running' | 'idle' | 'offline';

/**
 * Above this many steps a fan stops being a stepped device and becomes a
 * percentage one: 100 detent buttons is not a control. Six, which is what the
 * ceiling fan has, is.
 */
export const FAN_DETENT_SELECTOR_MAX_STEPS = 10;

export type FanCardDetailItem = {
  label: string;
  value: string;
};

export type FanCardModel = {
  title: string;
  state: NormalizedFanState;
  stateLabel: string;
  /** The single line a small card has room for. */
  compactStateLabel: string;
  caption: string;
  isOn: boolean;
  isAvailable: boolean;
  tone: FanCardTone;

  supportedFeatures?: number;
  supportsTurnOn: boolean;
  supportsTurnOff: boolean;
  supportsToggle: boolean;
  supportsSetSpeed: boolean;
  supportsPresetMode: boolean;
  supportsDirection: boolean;
  supportsOscillate: boolean;

  /**
   * The measured percentage, and nothing else. Undefined means the entity did
   * not report one, which is a different fact from zero and is shown as such.
   */
  percentage?: number;
  percentageStep?: number;
  speedCount?: number;
  /** The detent the measured percentage sits on, or undefined if none was measured. */
  speed?: number;
  hasMeasuredSpeed: boolean;
  speedLabel: string;
  /**
   * True when the speed should be offered as one button per detent rather than
   * as a slider, so a six-speed fan gets six positions instead of a continuous
   * range that lands between them.
   */
  usesSpeedDetents: boolean;

  /** The entity's own preset names, untranslated. Empty unless PRESET_MODE is declared. */
  presetModes: string[];
  presetMode?: string;
  direction?: FanDirection;
  oscillating?: boolean;

  pending: boolean;
  commandFeedback?: CommandFeedbackEntry;
  detailItems: FanCardDetailItem[];
};

type BuildFanCardModelInput = {
  widget: Widget;
  liveEntity?: MockEntityState;
  locale?: AppLocale;
};

function toTrimmedString(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function resolveTone(state: NormalizedFanState): FanCardTone {
  if (state === 'unavailable' || state === 'unknown') return 'offline';
  return state === 'on' ? 'running' : 'idle';
}

export function buildFanCardModel({
  widget,
  liveEntity,
  locale = DEFAULT_LOCALE,
}: BuildFanCardModelInput): FanCardModel {
  const rawAttributes = liveEntity?.rawAttributes;
  const rawState =
    (typeof liveEntity?.toggleOn === 'boolean' ? (liveEntity.toggleOn ? 'on' : 'off') : undefined) ??
    toTrimmedString(liveEntity?.state) ??
    toTrimmedString(liveEntity?.stateLabel) ??
    toTrimmedString(widget.status) ??
    (widget.isOn ? 'on' : 'off');
  const state = normalizeFanState(rawState);
  const isAvailable = state === 'on' || state === 'off';
  const isOn = state === 'on';

  const supportedFeatures = resolveFanSupportedFeatures(liveEntity);
  const supportsTurnOn = fanSupportsTurnOn(supportedFeatures);
  const supportsTurnOff = fanSupportsTurnOff(supportedFeatures);
  const supportsSetSpeed = fanSupportsSetSpeed(supportedFeatures);
  const supportsPresetMode = fanSupportsPresetMode(supportedFeatures);
  const supportsDirection = fanSupportsDirection(supportedFeatures);
  const supportsOscillate = fanSupportsOscillate(supportedFeatures);

  // Speed data is only read when SET_SPEED is declared. A fan without the flag
  // that happens to carry a stale `percentage` attribute still gets no speed
  // control and no speed reading, because it cannot be asked to change it.
  const percentage = supportsSetSpeed ? resolveFanPercentageAttribute(rawAttributes) : undefined;
  const percentageStep = supportsSetSpeed ? resolveFanPercentageStep(rawAttributes) : undefined;
  const speedCount = supportsSetSpeed ? resolveFanSpeedCount(rawAttributes) : undefined;
  const hasMeasuredSpeed = percentage !== undefined;
  // Home Assistant keeps the last percentage on a fan that was switched off.
  // That is the speed it will resume at, not what it is doing, so an off fan
  // sits on the off detent.
  const speed =
    hasMeasuredSpeed && speedCount !== undefined
      ? state === 'off'
        ? 0
        : fanPercentageToSpeed(percentage, speedCount)
      : undefined;

  const presetModes = supportsPresetMode ? resolveFanPresetModes(rawAttributes) : [];
  const presetMode = supportsPresetMode ? resolveFanPresetMode(liveEntity, rawAttributes) : undefined;
  const direction = supportsDirection ? resolveFanDirection(rawAttributes) : undefined;
  const oscillating = supportsOscillate ? resolveFanOscillating(rawAttributes) : undefined;

  const commandFeedback = readCommandFeedback(rawAttributes);
  const pending = commandFeedback?.state === 'pending';

  const title =
    widget.title ||
    toTrimmedString(rawAttributes?.friendly_name) ||
    translateForLocale(locale, 'controls.fan.title');
  const stateLabel = translateFanState(state, locale);

  // The speed line reports what was measured or says that nothing was. A fan
  // that is on while reporting `percentage: null` is a real case, and calling
  // it "speed 0" would be a number nobody measured.
  const speedLabel = !supportsSetSpeed
    ? stateLabel
    : !isAvailable
      ? stateLabel
      : !hasMeasuredSpeed
        ? translateForLocale(locale, 'card.fan.speedUnknown')
        : speed !== undefined && speedCount !== undefined
          ? speed <= 0
            ? translateForLocale(locale, 'card.fan.speedOff')
            : translateForLocale(locale, 'card.fan.speedOfCount', { speed, count: speedCount })
          : translateForLocale(locale, 'card.fan.speedPercent', { value: percentage });

  const compactStateLabel =
    isAvailable && supportsSetSpeed && hasMeasuredSpeed && isOn ? speedLabel : stateLabel;

  const caption = !isAvailable
    ? translateForLocale(locale, state === 'unavailable' ? 'card.fan.caption.unavailable' : 'card.fan.caption.unknown')
    : pending
      ? translateForLocale(locale, 'card.fan.pending')
      : isOn
        ? supportsSetSpeed && hasMeasuredSpeed
          ? speedLabel
          : translateForLocale(locale, 'card.fan.caption.on')
        : translateForLocale(locale, 'card.fan.caption.off');

  const detailItems: FanCardDetailItem[] = [
    { label: translateForLocale(locale, 'card.fan.detail.state'), value: stateLabel },
  ];
  if (supportsSetSpeed) {
    detailItems.push({ label: translateForLocale(locale, 'card.fan.detail.speed'), value: speedLabel });
  }
  if (supportsPresetMode && presetMode) {
    // The preset name is the entity's own word and is shown verbatim.
    detailItems.push({ label: translateForLocale(locale, 'card.fan.detail.preset'), value: presetMode });
  }
  if (supportsDirection && direction) {
    detailItems.push({
      label: translateForLocale(locale, 'card.fan.detail.direction'),
      value: translateForLocale(locale, `controls.fan.direction.${direction}`),
    });
  }
  if (supportsOscillate && oscillating !== undefined) {
    detailItems.push({
      label: translateForLocale(locale, 'card.fan.detail.oscillation'),
      value: translateForLocale(locale, oscillating ? 'controls.fan.oscillationOn' : 'controls.fan.oscillationOff'),
    });
  }

  return {
    title,
    state,
    stateLabel,
    compactStateLabel,
    caption,
    isOn,
    isAvailable,
    tone: resolveTone(state),

    supportedFeatures,
    supportsTurnOn,
    supportsTurnOff,
    supportsToggle: supportsTurnOn || supportsTurnOff,
    supportsSetSpeed,
    supportsPresetMode,
    supportsDirection,
    supportsOscillate,

    percentage,
    percentageStep,
    speedCount,
    speed,
    hasMeasuredSpeed,
    speedLabel,
    usesSpeedDetents: speedCount !== undefined && speedCount <= FAN_DETENT_SELECTOR_MAX_STEPS,

    presetModes,
    presetMode,
    direction,
    oscillating,

    pending,
    commandFeedback,
    detailItems,
  };
}
