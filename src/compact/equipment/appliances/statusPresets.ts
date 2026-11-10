import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { StatusPresetName } from '../profiles/profileCatalogue';
import { isOff, numberAttr, stringAttr } from './applianceControls';
import { slotEntity, type Appliance } from './applianceModel';

/**
 * The ways a card and a page header put an appliance in one line, by name,
 * for profiles to pick from: the parts of the line and the number shown
 * large (a temperature, a humidity). Each reads the profile's slots.
 */

export type StatusTools = {
  t: (key: TranslationKey, values?: Record<string, string | number>) => string;
  // An option name as the household reads it ("medium_low" → "Medium low").
  label: (value: string) => string;
  format: (value: number, unit?: string, step?: number) => string;
  formatTime: (ms: number) => string;
};

export type StatusParts = { parts: string[]; value: string | null };

type Preset = (appliance: Appliance, states: HaEntityStateMap, tools: StatusTools) => StatusParts;

const stateOf = (appliance: Appliance, states: HaEntityStateMap, slot: string) => {
  const entity = slotEntity(appliance, slot);
  return entity ? states[entity.entityId] : undefined;
};

const onOff = (tools: StatusTools, on: boolean) => tools.t(on ? 'equipment.state.on' : 'equipment.state.off');

export const STATUS_PRESETS: Record<StatusPresetName, Preset> = {
  climate: (appliance, states, tools) => {
    const primary = stateOf(appliance, states, 'primary');
    const parts: string[] = [];
    const current = numberAttr(primary, 'current_temperature');
    const target = numberAttr(primary, 'temperature');
    parts.push(isOff(primary?.state) ? onOff(tools, false) : tools.label(primary!.state));
    const fan = stringAttr(primary, 'fan_mode');
    if (!isOff(primary?.state) && fan) parts.push(tools.t('equipment.status.fan', { value: tools.label(fan) }));
    if (current !== undefined) parts.push(tools.t('equipment.climate.room', { value: tools.format(current, '°', 0.1) }));
    return { parts, value: target !== undefined ? tools.format(target, '°', 0.5) : null };
  },
  humidifier: (appliance, states, tools) => {
    const primary = stateOf(appliance, states, 'primary');
    const parts: string[] = [];
    const target = numberAttr(primary, 'humidity');
    const current = numberAttr(primary, 'current_humidity');
    const mode = stringAttr(primary, 'mode');
    parts.push(onOff(tools, !isOff(primary?.state)));
    if (!isOff(primary?.state) && mode) parts.push(tools.label(mode));
    if (target !== undefined) parts.push(tools.t('equipment.status.target', { value: `${target}%` }));
    return { parts, value: current !== undefined ? `${current}%` : null };
  },
  fan: (appliance, states, tools) => {
    const primary = stateOf(appliance, states, 'primary');
    const parts: string[] = [];
    const percentage = numberAttr(primary, 'percentage');
    parts.push(onOff(tools, !isOff(primary?.state)));
    if (!isOff(primary?.state) && percentage !== undefined) parts.push(`${Math.round(percentage)}%`);
    const light = slotEntity(appliance, 'light');
    if (light) parts.push(tools.t(states[light.entityId]?.state === 'on' ? 'equipment.status.lightOn' : 'equipment.status.lightOff'));
    return { parts, value: null };
  },
  tv: (appliance, states, tools) => {
    const primary = stateOf(appliance, states, 'primary');
    const on = !isOff(primary?.state);
    const parts = [onOff(tools, on)];
    const source = stringAttr(primary, 'source') ?? stringAttr(primary, 'app_name');
    if (on && source) parts.push(source);
    return { parts, value: null };
  },
  fridge: (appliance, states, tools) => {
    const parts: string[] = [];
    const door = slotEntity(appliance, 'door');
    if (door) parts.push(tools.t(states[door.entityId]?.state === 'on' ? 'equipment.attention.doorOpen' : 'equipment.status.doorClosed'));
    const temperature = Number(stateOf(appliance, states, 'primary')?.state);
    return { parts, value: Number.isFinite(temperature) ? tools.format(temperature, '°', 1) : null };
  },
  feeder: (appliance, states, tools) => {
    const parts: string[] = [];
    const status = stateOf(appliance, states, 'status')?.state;
    if (status && status !== 'unknown') parts.push(tools.label(status));
    const last = stateOf(appliance, states, 'last')?.state;
    if (last && Number.isFinite(Number(last))) parts.push(tools.t('equipment.status.lastMeal', { count: Number(last) }));
    return { parts, value: null };
  },
  litter: (appliance, states, tools) => {
    const parts: string[] = [];
    const count = Number(stateOf(appliance, states, 'uses')?.state ?? Number.NaN);
    if (Number.isFinite(count)) parts.push(tools.t('equipment.status.visits', { count }));
    const lastVisit = Date.parse(stateOf(appliance, states, 'presence')?.state ?? '');
    if (Number.isFinite(lastVisit)) parts.push(tools.t('equipment.status.lastVisit', { time: tools.formatTime(lastVisit) }));
    return { parts, value: null };
  },
  plug: (appliance, states, tools) => {
    const parts: string[] = [];
    const primary = stateOf(appliance, states, 'primary');
    const watts = Number(stateOf(appliance, states, 'power')?.state ?? Number.NaN);
    if (primary) parts.push(onOff(tools, !isOff(primary.state)));
    if (Number.isFinite(watts)) parts.push(tools.format(watts, 'W', watts < 10 ? 0.1 : 1));
    const autoOff = stateOf(appliance, states, 'autoOff');
    const minutes = stateOf(appliance, states, 'autoOffMinutes');
    if (autoOff?.state === 'on' && minutes) parts.push(tools.t('equipment.status.autoOff', { count: Number(minutes.state) || 0 }));
    return { parts, value: null };
  },
  generic: (appliance, states, tools) => {
    const primary = stateOf(appliance, states, 'primary');
    return { parts: primary ? [tools.label(primary.state)] : [], value: null };
  },
};
