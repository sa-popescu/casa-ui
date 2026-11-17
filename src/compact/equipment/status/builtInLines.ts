import type { TranslationKey } from '../../../i18n/translations';
import { STATUS_PRESET_NAMES, type StatusPresetName } from '../profiles/profileCatalogue';
import type { ProfileText, StatusLine } from '../profiles/profileTypes';

/**
 * Casa UI's own status lines, by name, as data: what the built-in profiles
 * name in their `status`, and what a household starts from when it changes
 * one. Each reads the slots of the profile it was written for; a part whose
 * slot holds nothing is left out (statusLineModel.ts).
 *
 * A built-in profile's version (profileEditor/editorModel.ts) is taken over
 * the name, not over these parts: a change here that the household should be
 * told about needs a new name. statusLineModel.test.ts pins these lines so
 * such a change is never made by accident.
 */

const key = (name: TranslationKey): ProfileText => ({ key: name });
const primary = { slot: 'primary' };

export const BUILT_IN_LINES: Record<StatusPresetName, StatusLine> = {
  // "Cool · fan medium · in the room 23.5°", the target large.
  climate: {
    parts: [
      { from: primary, show: 'text', offWords: key('equipment.state.off') },
      { from: primary, attributes: ['fan_mode'], show: 'text', words: key('equipment.status.fan'), when: 'on' },
      { from: primary, attributes: ['current_temperature'], show: 'number', unit: '°', step: 0.1, words: key('equipment.climate.room') },
    ],
    value: { from: primary, attributes: ['temperature'], unit: '°', step: 0.5 },
  },
  // "On · Auto · target 55%", the room's humidity large.
  humidifier: {
    parts: [
      { from: primary, show: 'onOff' },
      { from: primary, attributes: ['mode'], show: 'text', when: 'on' },
      { from: primary, attributes: ['humidity'], show: 'number', unit: '%', words: key('equipment.status.target') },
    ],
    value: { from: primary, attributes: ['current_humidity'], unit: '%' },
  },
  // "On · 50% · light off".
  fan: {
    parts: [
      { from: primary, show: 'onOff' },
      { from: primary, attributes: ['percentage'], show: 'number', unit: '%', step: 1, when: 'on' },
      { from: { slot: 'light' }, show: 'onOff', words: key('equipment.status.lightOn'), offWords: key('equipment.status.lightOff') },
    ],
  },
  // "On · HDMI 1": the source as the TV names it, else the app.
  tv: {
    parts: [
      { from: primary, show: 'onOff' },
      { from: primary, attributes: ['source', 'app_name'], show: 'raw', when: 'on' },
    ],
  },
  // "Door closed", the temperature large.
  fridge: {
    parts: [{ from: { slot: 'door' }, show: 'onOff', words: key('equipment.attention.doorOpen'), offWords: key('equipment.status.doorClosed') }],
    value: { from: primary, unit: '°', step: 1 },
  },
  // "Feeding · last meal: 2 portions".
  feeder: {
    parts: [
      { from: { slot: 'status' }, show: 'text' },
      { from: { slot: 'last' }, show: 'number', words: key('equipment.status.lastMeal') },
    ],
  },
  // "3 visits today · the last at 08:12".
  litter: {
    parts: [
      { from: { slot: 'uses' }, show: 'number', words: key('equipment.status.visits') },
      { from: { slot: 'presence' }, show: 'time', words: key('equipment.status.lastVisit') },
    ],
  },
  // "On · 2.4 W · turns off by itself after 30 min".
  plug: {
    parts: [
      { from: primary, show: 'onOff' },
      { from: { slot: 'power' }, show: 'number', unit: 'W', step: 'auto' },
      { from: { slot: 'autoOffMinutes' }, show: 'number', words: key('equipment.status.autoOff'), when: { slot: 'autoOff' } },
    ],
  },
  // The state of the main control.
  generic: { parts: [{ from: primary, show: 'text' }] },
};

/** The line a profile's `status` stands for: its own, or Casa UI's by name (the plain one for a name no longer known). */
export function statusLineOf(status: string | StatusLine): StatusLine {
  if (typeof status !== 'string') return status;
  return (STATUS_PRESET_NAMES as readonly string[]).includes(status) ? BUILT_IN_LINES[status as StatusPresetName] : BUILT_IN_LINES.generic;
}

/**
 * The catalogue words Casa UI's lines use. A household's line may keep them
 * (they carry the plural and the four languages), and only them: any other
 * key in a stored line is dropped when it is read.
 */
export const BUILT_IN_WORD_KEYS: ReadonlySet<string> = new Set(
  Object.values(BUILT_IN_LINES).flatMap((line) =>
    line.parts.flatMap((part) => [part.words, part.offWords].flatMap((words) => (words && 'key' in words ? [words.key] : []))),
  ),
);
