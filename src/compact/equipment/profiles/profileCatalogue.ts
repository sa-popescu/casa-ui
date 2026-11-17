/**
 * What a profile may name, as plain lists: the blocks a page is built from,
 * the names of Casa UI's status lines, the icons. The drawing is in
 * src/compact/equipment/appliances (applianceBlocks.tsx, profileIcons.ts)
 * and the lines in src/compact/equipment/status/builtInLines.ts; a test keeps
 * those and these lists the same, so the profile engine and its checks stay
 * free of React.
 *
 * A block "claims" the slots whose entities it draws; the page lists every
 * entity no block claimed under the blocks, so nothing is shown twice and
 * nothing is out of reach. It has something to draw when one of its
 * "needsAny" slots holds an entity; the editor says so when none does.
 */

export const BLOCK_CATALOGUE = {
  climate: { claims: ['primary', 'features'], needsAny: ['primary'] },
  humidifier: { claims: ['primary', 'mist'], needsAny: ['primary'] },
  fan: { claims: ['primary'], needsAny: ['primary'] },
  tv: { claims: ['primary', 'remote', 'restart', 'terminate', 'players'], needsAny: ['primary', 'remote'] },
  litter: {
    claims: [
      'weight',
      'uses',
      'time',
      'clean',
      'empty',
      'deodorize',
      'calibrate',
      'autoClean',
      'autoDeodorize',
      'delay',
      'interval',
      'sensitivity',
      'capacity',
      'sand',
      'childLock',
      'presence',
      'events',
    ],
    needsAny: ['weight', 'uses', 'clean', 'autoClean', 'presence'],
  },
  feeder: { claims: ['primary', 'amount', 'status', 'last'], needsAny: ['primary', 'amount'] },
  fridge: { claims: ['primary'], needsAny: ['primary'] },
  plug: { claims: ['primary', 'readings'], needsAny: ['primary', 'readings'] },
  // Any appliance's readings, large: what it measures, what it draws.
  readings: { claims: ['readings'], needsAny: ['readings'] },
  // The appliance's actions (actions/actionModel.ts): they call entities,
  // they draw none, so the plain rows still list them. It has something to
  // draw when the appliance has an action; a page draws it under its other
  // blocks unless the profile puts it somewhere else.
  actions: { claims: [], needsAny: [] },
  // What the appliance replaces or refills (consumables/consumableModel.ts):
  // like the actions, drawn under the other blocks unless the profile puts
  // it elsewhere, when the appliance has any.
  consumables: { claims: [], needsAny: [] },
} as const satisfies Record<string, { claims: readonly string[]; needsAny: readonly string[] }>;

export type BlockType = keyof typeof BLOCK_CATALOGUE;

export const BLOCK_TYPES = Object.keys(BLOCK_CATALOGUE) as BlockType[];

export function isBlockType(value: string): value is BlockType {
  return Object.hasOwn(BLOCK_CATALOGUE, value);
}

export const STATUS_PRESET_NAMES = ['climate', 'humidifier', 'fan', 'tv', 'fridge', 'feeder', 'litter', 'plug', 'generic'] as const;

export type StatusPresetName = (typeof STATUS_PRESET_NAMES)[number];

export const ICON_NAMES = [
  'air-vent',
  'tv',
  'cat',
  'droplets',
  'fan',
  'paw-print',
  'plug',
  'refrigerator',
  'sparkles',
  'cpu',
  'washing-machine',
  'microwave',
  'heater',
  'lamp',
  'coffee',
  'bot',
  'thermometer',
  'zap',
  'waves',
  'wind',
  // Mostly for actions.
  'play',
  'power',
  'refresh',
  'timer',
  'sun',
  'moon',
  'scale',
  'bell',
] as const;

export type IconName = (typeof ICON_NAMES)[number];
