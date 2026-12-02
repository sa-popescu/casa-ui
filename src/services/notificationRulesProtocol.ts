/**
 * Casa UI's actionable notifications, as the integration takes them
 * (custom_components/casaui/notification_rules.py and notifications.py).
 *
 * The rules are one document the integration stores with compare-and-set and
 * runs itself, so they work with the app closed:
 *
 * - `casaui/notifications/get` `{}` answers the document with its fingerprint,
 *   the people and companion app devices that can receive notifications, the
 *   status of each rule and the language the texts are sent in;
 * - `casaui/notifications/set` `{ value, expected_fingerprint }` stores the
 *   rules if nobody changed them meanwhile, or answers `conflict`;
 * - `casaui/notifications/test` `{ recipient }` sends one test notification;
 * - `casaui/notifications/history` `{}` answers the last 100 sends and presses;
 * - `casaui/notifications/summary` `{}` answers the rules as any member may
 *   read them: what each watches, on or off, who receives it by name.
 *
 * The summary is for every signed-in user, the other four for administrators. The panel bridge passes them only in
 * exactly these shapes (useHaPanelBridgeConnection.ts and the parent in
 * docs/home-assistant-panel-bridge.md), and the integration checks again.
 */

// The protocol stands in small files under ./notificationRules/; every name
// is still imported from here.
export {
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_TEST_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  NOTIFICATIONS_ITEM_TYPE,
  NOTIFICATIONS_ACT_TYPE,
  NOTIFICATION_ID_PATTERN,
  NOTIFICATION_ACTION_PATTERN,
  NOTIFICATIONS_SCHEMA,
  NOTIFICATIONS_VERSION,
  NOTIFICATIONS_MAX_CHARS,
  NOTIFICATION_RULE_KINDS,
  LEFT_ON_MODES,
  CUSTOM_ACTION_VERBS,
  NOTIFICATION_LIMITS,
  MINUTES_BOUNDS,
  LEFT_ON_MINUTES_BOUNDS,
  REPEAT_BOUNDS,
  SAFETY_REPEAT_BOUNDS,
  THRESHOLD_BOUNDS,
  KIND_DOMAINS,
  AUTO_ENTITY_KINDS,
  VERB_DOMAINS,
  RULE_ID_PATTERN,
  ENTITY_ID_PATTERN,
  PERSON_RECIPIENT_PATTERN,
  DEVICE_RECIPIENT_PATTERN,
  CLOCK_TIME_PATTERN,
} from './notificationRules/notificationRulesDocument';
export type {
  NotificationRuleKind,
  LeftOnMode,
  CustomActionVerb,
  QuietHours,
  CustomAction,
  LeftOpenRule,
  LeftOnRule,
  UnavailableRule,
  LowBatteryRule,
  SafetyRule,
  CustomRule,
  NotificationRule,
  NotificationsDocument,
} from './notificationRules/notificationRulesDocument';
export * from './notificationRules/notificationRulesValidation';
export * from './notificationRules/notificationBridgeMessages';
export * from './notificationRules/notificationAnswers';
