import { describe, expect, it } from 'vitest';
import {
  notificationRuleProblem,
  notificationsDocumentProblem,
  parseNotificationTestAnswer,
  parseNotificationsHistory,
  parseNotificationsSnapshot,
  parseNotificationsSummary,
  parseNotificationsWriteAnswer,
} from './notificationRulesProtocol';
import { SAMPLE_FINGERPRINT, sampleDocument, sampleRule } from './notificationRulesProtocol.fixture';

describe('notification rules document', () => {
  it('takes a valid rule of every template', () => {
    for (const kind of ['left_open', 'left_on', 'unavailable', 'low_battery', 'safety', 'custom'] as const) {
      expect(notificationRuleProblem(sampleRule(kind))).toBeNull();
    }
  });

  it('names the first problem like the integration', () => {
    expect(notificationRuleProblem(sampleRule('left_on', { mode: 'duration', minutes: 10 }))).toBe('minutes out of bounds');
    expect(notificationRuleProblem(sampleRule('left_on', { mode: 'away', minutes: 0 }))).toBeNull();
    expect(notificationRuleProblem(sampleRule('left_open', { minutes: 1.5 }))).toBe('minutes out of bounds');
    expect(notificationRuleProblem(sampleRule('safety', { entities: ['sensor.leak'] }))).toBe('an entity of the wrong domain');
    expect(notificationRuleProblem(sampleRule('custom', { state: '  ' }))).toBe('invalid state');
    expect(notificationRuleProblem(sampleRule('custom', { entities: ['sensor.power'], action: { verb: 'off', entity_id: null } }))).toBe(
      'the action cannot act on the watched entities',
    );
    expect(notificationsDocumentProblem({ ...sampleDocument(), extra: true })).toMatch(/exactly schema/);
    expect(notificationsDocumentProblem(sampleDocument(sampleRule('left_open'), sampleRule('left_open')))).toBe(
      'two rules have the same id',
    );
    expect(notificationsDocumentProblem(sampleDocument(sampleRule('left_open', { recipients: ['person.X'] })))).toBe(
      'rules[0]: invalid recipients',
    );
  });
});

describe('notification answers', () => {
  it('reads the members’ summary, trusting nothing', () => {
    const rules = parseNotificationsSummary({
      rules: [
        { id: 'r1', kind: 'left_open', name: 'Frigider', enabled: true, entities: ['binary_sensor.refrigerator_door', 'not an id'], minutes: 5, mode: null, threshold: null, state: null, action: null, quiet_hours: { start: '22:00', end: '07:00' }, repeat_minutes: null, recipients: ['Andrei', 3] },
        { id: 'r2', kind: 'custom', name: '', enabled: false, entities: [], minutes: 0, mode: null, threshold: null, state: 'on', action: 'unlock', quiet_hours: null, repeat_minutes: 30, recipients: [] },
        { id: 'Bad', kind: 'safety', enabled: true, entities: [], minutes: 0, recipients: [] },
      ],
    });
    expect(rules).toHaveLength(2);
    expect(rules?.[0]).toMatchObject({ entities: ['binary_sensor.refrigerator_door'], quietHours: { start: '22:00', end: '07:00' }, recipients: ['Andrei'] });
    expect(rules?.[1]).toMatchObject({ action: null, repeatMinutes: 30, enabled: false });
    expect(parseNotificationsSummary({ rules: 'none' })).toBeNull();
  });

  const stored = {
    document: 'notifications',
    value: sampleDocument(sampleRule('left_open')),
    revision: 3,
    updated_at: '2026-09-30T10:00:00+00:00',
    fingerprint: SAMPLE_FINGERPRINT,
  };

  it('reads the get answer, trusting nothing', () => {
    const snapshot = parseNotificationsSnapshot({
      ...stored,
      recipients: {
        people: [
          { id: 'person.andrei', name: 'Andrei', services: ['mobile_app_iphone_andrei', 'notify.bad'] },
          { id: 'not a person', name: 'X', services: [] },
        ],
        devices: [{ id: 'mobile_app_lenovotablet', name: 'LenovoTablet', person: null }],
      },
      rule_status: { r1: { last_sent_at: '2026-09-30T09:00:00+00:00', entities: 1, active: 1, snoozed: 0 }, 'Bad Id': {} },
      language: 'ro',
    });
    expect(snapshot?.document.rules).toHaveLength(1);
    expect(snapshot?.recipients.people).toEqual([
      { id: 'person.andrei', name: 'Andrei', services: ['mobile_app_iphone_andrei'] },
    ]);
    expect(snapshot?.ruleStatus).toEqual({
      r1: { lastSentAt: '2026-09-30T09:00:00+00:00', entities: 1, active: 1, snoozed: 0 },
    });
    expect(snapshot?.language).toBe('ro');
  });

  it('starts from an empty document while there are no rules', () => {
    const snapshot = parseNotificationsSnapshot({ ...stored, value: null, fingerprint: null, revision: 0 });
    expect(snapshot?.document).toEqual(sampleDocument());
    expect(snapshot?.fingerprint).toBeNull();
    expect(parseNotificationsSnapshot({ ...stored, value: null })).toBeNull();
    expect(parseNotificationsSnapshot({ ...stored, value: { rules: 'no' } })).toBeNull();
    expect(parseNotificationsSnapshot({ ...stored, document: 'shared_house' })).toBeNull();
  });

  it('reads the set, test and history answers', () => {
    expect(parseNotificationsWriteAnswer({ status: 'conflict', ...stored })?.status).toBe('conflict');
    expect(parseNotificationsWriteAnswer({ status: 'maybe', ...stored })).toBeNull();
    expect(parseNotificationTestAnswer({ status: 'sent', targets: ['iPhone - Andrei', 3] })).toEqual({
      status: 'sent',
      targets: ['iPhone - Andrei'],
    });
    expect(parseNotificationTestAnswer({ status: 'queued' })).toBeNull();
    const history = parseNotificationsHistory({
      entries: [
        { at: '2026-09-30T10:00:00+00:00', event: 'action', rule_id: 'r1', rule_name: '', rule_kind: 'left_open', entity_id: 'cover.garage', entity_name: 'Garaj', recipients: [], outcome: 'done', verb: 'close', user_name: 'Andrei' },
        { at: 'yesterday', event: 'notification', outcome: 'sent' },
        { at: '2026-09-30T10:00:00+00:00', event: 'notification', outcome: 'exploded' },
      ],
    });
    expect(history).toHaveLength(1);
    expect(history?.[0]).toMatchObject({ event: 'action', verb: 'close', userName: 'Andrei', ruleKind: 'left_open' });
  });
});
