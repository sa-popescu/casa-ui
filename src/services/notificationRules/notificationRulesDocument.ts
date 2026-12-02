// The notification rules document as the integration stores it: the message
// types, the limits and bounds, the patterns, and the type of each rule.

export const NOTIFICATIONS_GET_TYPE = 'casaui/notifications/get';
export const NOTIFICATIONS_SET_TYPE = 'casaui/notifications/set';
export const NOTIFICATIONS_TEST_TYPE = 'casaui/notifications/test';
export const NOTIFICATIONS_HISTORY_TYPE = 'casaui/notifications/history';
export const NOTIFICATIONS_SUMMARY_TYPE = 'casaui/notifications/summary';
// One notification's own page, and its buttons pressed there: for the people
// it was sent to (custom_components/casaui/notifications.py).
export const NOTIFICATIONS_ITEM_TYPE = 'casaui/notifications/item';
export const NOTIFICATIONS_ACT_TYPE = 'casaui/notifications/act';
export const NOTIFICATION_ID_PATTERN = /^[0-9a-f]{16}$/;
export const NOTIFICATION_ACTION_PATTERN = /^CASAUI_[A-Za-z0-9_]{1,150}$/;

export const NOTIFICATIONS_SCHEMA = 'casaui-notifications';
export const NOTIFICATIONS_VERSION = 1;
/** The store refuses larger documents; the bridge refuses them first. */
export const NOTIFICATIONS_MAX_CHARS = 1_048_576;

export const NOTIFICATION_RULE_KINDS = [
  'left_open',
  'left_on',
  'unavailable',
  'low_battery',
  'safety',
  'custom',
] as const;
export type NotificationRuleKind = (typeof NOTIFICATION_RULE_KINDS)[number];

export const LEFT_ON_MODES = ['away', 'duration'] as const;
export type LeftOnMode = (typeof LEFT_ON_MODES)[number];

/** The buttons a custom rule may offer: nothing opens, unlocks or disarms. */
export const CUSTOM_ACTION_VERBS = ['off', 'on', 'close', 'lock'] as const;
export type CustomActionVerb = (typeof CUSTOM_ACTION_VERBS)[number];

export const NOTIFICATION_LIMITS = {
  rules: 50,
  entities: 50,
  recipients: 10,
  name: 60,
  state: 64,
  message: 160,
} as const;

export const MINUTES_BOUNDS: Record<Exclude<NotificationRuleKind, 'left_on'>, readonly [number, number]> = {
  left_open: [1, 1440],
  unavailable: [1, 1440],
  low_battery: [0, 0],
  safety: [0, 0],
  custom: [0, 1440],
};
export const LEFT_ON_MINUTES_BOUNDS: Record<LeftOnMode, readonly [number, number]> = {
  away: [0, 240],
  duration: [30, 2880],
};
export const REPEAT_BOUNDS = [15, 1440] as const;
export const SAFETY_REPEAT_BOUNDS = [5, 1440] as const;
export const THRESHOLD_BOUNDS = [5, 50] as const;

/** Which entities each template may watch; null: any. */
export const KIND_DOMAINS: Record<NotificationRuleKind, readonly string[] | null> = {
  left_open: ['binary_sensor', 'cover'],
  left_on: ['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean', 'humidifier'],
  unavailable: null,
  low_battery: ['sensor', 'binary_sensor'],
  safety: ['binary_sensor'],
  custom: null,
};
/** Low battery and safety rules without entities watch every matching sensor. */
export const AUTO_ENTITY_KINDS: readonly NotificationRuleKind[] = ['low_battery', 'safety'];

/** The domains each custom button can act on. */
export const VERB_DOMAINS: Record<CustomActionVerb, readonly string[]> = {
  off: ['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean', 'humidifier', 'siren'],
  on: ['light', 'switch', 'fan', 'input_boolean', 'humidifier'],
  close: ['cover', 'valve'],
  lock: ['lock'],
};

export const RULE_ID_PATTERN = /^[a-z0-9]{1,24}$/;
export const ENTITY_ID_PATTERN = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,190}$/;
export const PERSON_RECIPIENT_PATTERN = /^person\.[a-z0-9_]{1,64}$/;
export const DEVICE_RECIPIENT_PATTERN = /^mobile_app_[a-z0-9_]{1,64}$/;
export const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Shared by the bridge's set message and the stored answers; not part of the protocol's public names. */
export const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;

export type QuietHours = { start: string; end: string };
export type CustomAction = { verb: CustomActionVerb; entity_id: string | null };

type RuleBase = {
  id: string;
  name: string;
  enabled: boolean;
  entities: string[];
  minutes: number;
  recipients: string[];
  quiet_hours: QuietHours | null;
  repeat_minutes: number | null;
};

export type LeftOpenRule = RuleBase & { kind: 'left_open' };
export type LeftOnRule = RuleBase & { kind: 'left_on'; mode: LeftOnMode };
export type UnavailableRule = RuleBase & { kind: 'unavailable' };
export type LowBatteryRule = RuleBase & { kind: 'low_battery'; threshold: number };
export type SafetyRule = RuleBase & { kind: 'safety' };
export type CustomRule = RuleBase & {
  kind: 'custom';
  state: string;
  action: CustomAction | null;
  message: string;
};
export type NotificationRule =
  | LeftOpenRule
  | LeftOnRule
  | UnavailableRule
  | LowBatteryRule
  | SafetyRule
  | CustomRule;

export type NotificationsDocument = {
  schema: typeof NOTIFICATIONS_SCHEMA;
  version: typeof NOTIFICATIONS_VERSION;
  rules: NotificationRule[];
};
