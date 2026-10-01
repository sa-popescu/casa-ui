import type { HouseMode, HouseModeTriggers } from './houseModes';

export const SAMPLE_HOUSE_MODES_FINGERPRINT = 'a'.repeat(64);

function triggers(overrides: Partial<HouseModeTriggers> = {}): HouseModeTriggers {
  return { away: null, arrive: false, time: null, sun: null, from_modes: [], ...overrides };
}

/** The four default modes with a few actions of every kind, as the integration stores them. */
export function sampleHouseModes(): HouseMode[] {
  return [
    {
      id: 'home',
      name: 'Acasă',
      icon: 'home',
      actions: [
        { kind: 'lights', power: 'on', scope: 'areas', targets: ['hol_intrare'], brightness: 60 },
        { kind: 'climate', scope: 'entities', targets: ['climate.acgree'], hvac_mode: 'heat', temperature: 21.5 },
      ],
      triggers: triggers({ arrive: true, from_modes: ['away', 'vacation'] }),
    },
    {
      id: 'away',
      name: 'Plecat',
      icon: 'away',
      actions: [
        { kind: 'lights', power: 'off', scope: 'all', targets: [], brightness: null },
        { kind: 'media', command: 'pause', scope: 'all', targets: [] },
        { kind: 'covers', position: 'close', scope: 'all', targets: [] },
        { kind: 'locks', command: 'lock', scope: 'all', targets: [] },
        { kind: 'run', entity: 'script.plecare' },
      ],
      triggers: triggers({ away: { minutes: 10 }, from_modes: ['home', 'night'] }),
    },
    {
      id: 'night',
      name: 'Noapte',
      icon: 'night',
      actions: [
        { kind: 'lights', power: 'off', scope: 'all', targets: [], brightness: null },
        { kind: 'climate', scope: 'entities', targets: ['climate.acgree'], hvac_mode: 'off', temperature: null },
      ],
      triggers: triggers({ time: '23:30', sun: { event: 'sunset', offset: -30 } }),
    },
    {
      id: 'vacation',
      name: 'Vacanță',
      icon: 'vacation',
      actions: [{ kind: 'locks', command: 'lock', scope: 'entities', targets: ['lock.usa'] }],
      triggers: triggers(),
    },
  ];
}

/** An answer of casaui/modes/get as the integration sends it. */
export function sampleHouseModesAnswer(overrides: Record<string, unknown> = {}) {
  return {
    modes: sampleHouseModes(),
    fingerprint: SAMPLE_HOUSE_MODES_FINGERPRINT,
    revision: 3,
    updated_at: '2026-09-30T10:00:00+00:00',
    active_mode: 'home',
    last_activation: null,
    entity_id: 'select.casaui_mod_casa',
    ...overrides,
  };
}
