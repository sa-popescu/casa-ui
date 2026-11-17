import type { AppLocale } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';

/**
 * An appliance profile says what a kind of appliance is and how its page
 * looks, as data: how to recognise one among Home Assistant's devices, which
 * of its entities plays which part (the slots), what its card says, the one
 * action worth a tap from the list, and the blocks of its page. The built-in
 * profiles (src/compact/equipment/profiles/builtIn) are written in this shape,
 * and the household's own profiles and changes, kept in the shared app
 * configuration, use the same one, so a new kind of appliance needs no code
 * unless it needs a block nobody has drawn yet.
 */

/** Words on screen: a key of Casa UI's catalogues, or the household's own words by language. */
export type ProfileText = { key: TranslationKey } | { text: Partial<Record<AppLocale, string>> };

export type EntityCategoryName = 'none' | 'config' | 'diagnostic';

/** Which entities of a device: every field given must hold. */
export type EntitySelector = {
  domain?: string[];
  // Home Assistant's device class, from the registry or else the state.
  deviceClass?: string[];
  category?: EntityCategoryName[];
  // A pattern (case-insensitive) tested on the integration's own name for the
  // entity and on its id without the domain. Integrations name things in
  // English whatever the language of the house, so those are the steady part.
  name?: string;
};

/** How a slot picks its entities among the device's, which are in entity id order. */
export type SlotSpec = {
  // Tried in order; the first that finds anything wins.
  find: EntitySelector[];
  // The first entity found, or all of them.
  pick?: 'one' | 'all';
  // 'prefer' (the default) takes a hidden entity only when no visible one
  // fits, 'only' never takes one, 'any' takes the first whatever it is.
  visible?: 'any' | 'prefer' | 'only';
};

/** Something a device has or is. */
export type DeviceCondition =
  // One of its entities fits; hidden ones count only when asked.
  | { entity: EntitySelector; includeHidden?: boolean }
  // A pattern (case-insensitive) on its name, the name given to it, its model and its maker.
  | { text: string }
  // The integration behind it.
  | { platform: string[] };

export type ProfileMatch = {
  // Every group needs one of its conditions to hold.
  require: DeviceCondition[][];
  // The score of a device that passes; the highest score wins.
  base: number;
  // What makes it more likely this kind, each adding its weight.
  signals?: Array<{ when: DeviceCondition; weight: number }>;
  // What rules it out.
  exclude?: DeviceCondition[];
};

/** When the card counts as running: an entity of the slot is in one of `is`, or in none of `isNot`. */
export type ActiveRule = { slot: string; is?: string[]; isNot?: string[] };

/** The one action a card offers: a service of the slot entity's own domain. */
export type QuickAction = {
  slot: string;
  // "press", "set_value"…, called on the slot's entity.
  service: string;
  data?: Record<string, string | number | boolean>;
  label: ProfileText;
};

/**
 * Where a part of the status line reads from: a part of the appliance (a
 * slot), so a kind carries to another house, or on one device one of that
 * device's own entities.
 */
export type StatusSource = { slot: string } | { entity: string };

/**
 * How a part puts what it reads: 'text' as the household reads it (an
 * option's name made readable), 'raw' exactly as the integration gives it,
 * 'onOff' in words for on and for off, 'number' with its unit and rounding,
 * 'time' as a time of day.
 */
export type StatusShow = 'text' | 'raw' | 'onOff' | 'number' | 'time';

/** A rounding step for a number (1, 0.5, 0.1), or 'auto': tenths under 10, whole from there. */
export type StatusStep = number | 'auto';

/** One part of the line under an appliance's name (status/statusLineModel.ts). */
export type StatusPart = {
  from: StatusSource;
  // Attributes of the entity instead of its state: the first that has a value.
  attributes?: string[];
  show: StatusShow;
  // A number's unit, and its rounding; as it comes when no step is given.
  unit?: string;
  step?: StatusStep;
  // The words around the value, "{}" where it goes (before it when there is
  // none). On an onOff part, the words when it is on.
  words?: ProfileText;
  // The words when it is off (off, unknown, unavailable), on an onOff or a text part.
  offWords?: ProfileText;
  // Only while its own entity is on ('on'), or while another part's is.
  when?: 'on' | { slot: string };
};

/** The number a card shows large: a temperature, a humidity. */
export type StatusValue = { from: StatusSource; attributes?: string[]; unit?: string; step?: StatusStep };

/** The line under an appliance's name: its parts joined with " · ", and the number shown large. */
export type StatusLine = { parts: StatusPart[]; value?: StatusValue };

/**
 * What an action calls. On a kind it is a part of the appliance (a slot), so
 * the kind carries to another house; on one device it is an entity, of that
 * device or a script, a scene or a button of the house (actions/actionModel.ts).
 */
export type ActionTarget = { slot: string } | { entity: string };

export type ActionData = Record<string, string | number | boolean>;

/** A button on the appliance's page that calls one Home Assistant service with fixed data. */
export type ApplianceAction = {
  // Steady among the actions of one kind or one device: their order, a device
  // leaving a kind's action out and the page's keys go by it.
  id: string;
  label: ProfileText;
  // A name from the icon catalogue (profileIcons.ts).
  icon: string;
  target: ActionTarget;
  // A service of the target entity's own domain ("set_value", "press").
  service: string;
  // The service's fields, checked against what Home Assistant says it takes.
  // The entity comes from the target, never from here.
  data?: ActionData;
  // Who may press it; everyone when left out.
  who?: 'everyone' | 'admins';
  // Asks before it is sent; a cover always asks.
  confirm?: boolean;
};

export type ConsumableUnit = 'days' | 'weeks' | 'months';

/**
 * Something of an appliance that is replaced or refilled: a filter, the
 * water, the sand (consumables/consumableModel.ts). It says it needs
 * replacing either by time since it was last marked replaced (`every`), or
 * through a sensor of the appliance (`sensor`). When it was replaced is kept
 * by the integration, per device, by this id.
 */
export type Consumable = {
  // Steady among the consumables of one kind or one device.
  id: string;
  label: ProfileText;
  // A name from the icon catalogue (profileIcons.ts).
  icon: string;
  // Replaced at this interval, counted from the last replacement...
  every?: { amount: number; unit: ConsumableUnit };
  // ...how many days before that it shows as soon; a week when left out.
  soonDays?: number;
  // ...or read from a sensor: a part on a kind, one of its entities on one device.
  sensor?: StatusSource;
  // A number from the sensor needs replacing at or below this (percent
  // left, a level); without it the sensor is a flag, on when it needs it.
  below?: number;
};

export type BlockSpec = { type: string };

export type ApplianceProfile = {
  id: string;
  name: ProfileText;
  // A name from the icon catalogue (profileIcons.ts).
  icon: string;
  // Place on the list: lower comes first, then by name.
  order: number;
  // How to recognise one. The generic profile has none: it takes the
  // appliances no other profile recognises (recognizeDevice.ts).
  match?: ProfileMatch;
  // The parts of the appliance; "primary" is the main one (the climate
  // entity, the TV's player), the one the power button and the card follow.
  slots: Record<string, SlotSpec>;
  // How the card and the page header put it in one line: the name of one of
  // Casa UI's lines (status/builtInLines.ts), or the household's own line.
  status: string | StatusLine;
  // Never "running" when left out.
  active?: ActiveRule;
  // Sensors that need someone when on, besides the problem, safety, leak, smoke and gas ones.
  attention?: EntitySelector[];
  quick?: QuickAction;
  // Buttons on the page of every appliance of this kind, in order.
  actions?: ApplianceAction[];
  // What every appliance of this kind has to replace or refill, in order.
  consumables?: Consumable[];
  // The page, top to bottom; every entity no block draws is listed under them.
  blocks: BlockSpec[];
  // 'wide' for blocks drawn in two columns of their own (the TV, the litter box).
  layout?: 'columns' | 'wide';
  // A TV reached through several integrations: when all its own players are
  // hidden, the one universal TV player of the house stands in for them.
  universalPlayer?: boolean;
  // Only on the household's changes to a built-in profile: which version of
  // the built-in one they were made over, so a later change of it is noticed.
  basedOn?: string;
};

/** The id of the profile for appliances no other profile recognises. */
export const GENERIC_PROFILE_ID = 'other';
