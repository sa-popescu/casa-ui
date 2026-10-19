import type { TranslationKey } from '../../i18n/translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

// Home Assistant's raw option names ("fan_only", "quiet") as words.
export function humanizeOption(value: string) {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

// The option values Home Assistant integrations share (climate and fan presets,
// humidifier modes, water heater operations, vacuum suction), mapped to labels
// the app translates. Anything else is shown as Home Assistant names it.
const OPTION_LABEL_KEYS: Record<string, TranslationKey> = {
  off: 'controls.climate.label.off',
  on: 'controls.common.on',
  heat: 'controls.climate.label.heat',
  cool: 'controls.climate.label.cool',
  auto: 'controls.climate.label.auto',
  heat_cool: 'controls.climate.label.automatic',
  dry: 'controls.climate.label.dry',
  fan_only: 'controls.climate.label.ventilation',
  low: 'controls.climate.label.low',
  medium: 'controls.climate.label.medium',
  mid: 'controls.climate.label.medium',
  middle: 'controls.climate.label.medium',
  high: 'controls.climate.label.high',
  turbo: 'controls.climate.label.turbo',
  quiet: 'controls.climate.label.quiet',
  silent: 'controls.climate.label.quiet',
  none: 'controls.climate.label.none',
  eco: 'controls.climate.label.eco',
  comfort: 'controls.climate.label.comfort',
  away: 'controls.climate.label.away',
  sleep: 'controls.climate.label.night',
  night: 'controls.climate.label.night',
  boost: 'controls.climate.label.boost',
  home: 'controls.climate.label.home',
  activity: 'controls.climate.label.activity',
  vertical: 'controls.climate.label.vertical',
  horizontal: 'controls.climate.label.horizontal',
  both: 'controls.climate.label.both',
  left: 'detailExtras.option.left',
  center: 'detailExtras.option.center',
  centre: 'detailExtras.option.center',
  right: 'detailExtras.option.right',
  normal: 'detailDevices.option.normal',
  baby: 'detailDevices.option.baby',
  manual: 'detailDevices.option.manual',
  smart: 'detailDevices.option.smart',
  nature: 'detailDevices.option.nature',
  natural: 'detailDevices.option.nature',
  breeze: 'detailDevices.option.breeze',
  strong: 'detailDevices.option.strong',
  gentle: 'detailDevices.option.gentle',
  standard: 'detailDevices.option.standard',
  balanced: 'detailDevices.option.balanced',
  max: 'detailDevices.option.max',
  electric: 'detailDevices.option.electric',
  gas: 'detailDevices.option.gas',
  heat_pump: 'detailDevices.option.heatPump',
  high_demand: 'detailDevices.option.highDemand',
  performance: 'detailDevices.option.performance',
  // Fan speeds between the usual three, and where the louvres stand (Gree).
  medium_low: 'detailDevices.option.mediumLow',
  medium_high: 'detailDevices.option.mediumHigh',
  default: 'detailDevices.option.default',
  swing_full: 'detailDevices.option.swingFull',
  fixed_upmost: 'detailDevices.option.fixedTop',
  fixed_middle_up: 'detailDevices.option.fixedUpperMiddle',
  fixed_middle: 'detailDevices.option.fixedMiddle',
  fixed_middle_low: 'detailDevices.option.fixedLowerMiddle',
  fixed_lowest: 'detailDevices.option.fixedBottom',
};

export function optionLabel(value: string, t: Translate): string {
  const key = OPTION_LABEL_KEYS[value.trim().toLowerCase()];
  return key ? t(key) : humanizeOption(value);
}
