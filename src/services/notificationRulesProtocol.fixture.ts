import type {
  NotificationRule,
  NotificationRuleKind,
  NotificationsDocument,
} from './notificationRulesProtocol';

/** A valid rule of each template, as the integration stores it. */
export function sampleRule(kind: NotificationRuleKind, overrides: Record<string, unknown> = {}): NotificationRule {
  const base = {
    id: 'r1',
    name: '',
    enabled: true,
    entities: [] as string[],
    minutes: 0,
    recipients: ['person.andrei'],
    quiet_hours: null,
    repeat_minutes: null,
  };
  const extras: Record<NotificationRuleKind, Record<string, unknown>> = {
    left_open: { kind, minutes: 5, entities: ['binary_sensor.refrigerator_door'] },
    left_on: { kind, mode: 'away', minutes: 10, entities: ['light.living'] },
    unavailable: { kind, minutes: 30, entities: ['sensor.motion_battery'] },
    low_battery: { kind, threshold: 20 },
    safety: { kind, repeat_minutes: 10 },
    custom: { kind, minutes: 10, entities: ['media_player.tv'], state: 'idle', action: null, message: '' },
  };
  return { ...base, ...extras[kind], ...overrides } as NotificationRule;
}

export function sampleDocument(...rules: NotificationRule[]): NotificationsDocument {
  return { schema: 'casaui-notifications', version: 1, rules };
}

export const SAMPLE_FINGERPRINT = 'a'.repeat(64);
