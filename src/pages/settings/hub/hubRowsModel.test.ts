import { describe, expect, it } from 'vitest';
import type { HouseHealthSummary } from '../houseHealth/model/healthIssues';
import {
  connectionTone,
  describeHubRow,
  statusLabel,
  systemHealthLabel,
  type HubRowContext,
  type HubRowText,
} from './hubRowsModel';

// Echoes the key and its parameters, so the expectations name what is said.
const text: HubRowText = {
  t: (key, parameters) => (parameters ? `${key} ${JSON.stringify(parameters)}` : key),
  locale: 'en',
  formatNumber: (value) => String(value),
  pluralLabel: (base, count) => `${base}#${count}`,
};

const context: HubRowContext = {
  houseHealthSummary: null,
  roomCount: 4,
  deviceAreaCandidateCount: 2,
  memberCount: 3,
  attentionEnabled: true,
  activeAttentionCategories: 5,
  alarmCount: 0,
  armedAlarmCount: 0,
  wallTabletEnabled: false,
  haStatus: 'connected',
  deviceAttentionCount: 0,
  deviceCount: 12,
  entityCount: 340,
  systemVitals: { hasSystemTelemetry: true, worstTone: 'ok' },
  availableUpdateCount: 0,
  developerMode: false,
  appVersion: '1.8.0',
};

function summary(attentionCount: number, criticalCount: number): HouseHealthSummary {
  return { attentionCount, criticalCount } as HouseHealthSummary;
}

describe('describeHubRow', () => {
  it('shows House health without a value until there is a summary, then its count and tone', () => {
    expect(describeHubRow('health', context, text)).toMatchObject({ value: null, tone: undefined });
    expect(describeHubRow('health', { ...context, houseHealthSummary: summary(0, 0) }, text)).toMatchObject({
      value: 'houseHealth.hub.allGood',
      tone: 'ok',
    });
    expect(describeHubRow('health', { ...context, houseHealthSummary: summary(3, 1) }, text)).toMatchObject({
      value: 'houseHealth.hub.attention {"count":3}',
      tone: 'danger',
      target: { kind: 'route', path: '/settings/health' },
    });
  });

  it('leaves out the profile and appearance rows when there is nothing to show', () => {
    expect(describeHubRow('profile', context, text)).toBeNull();
    expect(describeHubRow('appearance', context, text)).toBeNull();
    expect(
      describeHubRow('profile', { ...context, profile: { name: 'Elena', detail: 'elena@example.com' } }, text),
    ).toMatchObject({ title: 'Elena', subtitle: 'elena@example.com', avatar: { name: 'Elena' }, target: { kind: 'profile' } });
  });

  it('says whether an alarm is armed only when the house has one', () => {
    expect(describeHubRow('security', context, text)?.value).toBeNull();
    expect(describeHubRow('security', { ...context, alarmCount: 1 }, text)?.value).toBe('settings.hub.alarmDisarmed');
    expect(describeHubRow('security', { ...context, alarmCount: 2, armedAlarmCount: 1 }, text)?.value).toBe(
      'settings.hub.alarmArmed',
    );
  });

  it('opens the Updates window from the updates row, with the count of available ones', () => {
    expect(describeHubRow('updates', context, text)).toMatchObject({ value: 'settings.hub.upToDate', tone: undefined });
    expect(describeHubRow('updates', { ...context, availableUpdateCount: 2 }, text)).toMatchObject({
      value: 'settings.hub.updatesAvailable#2',
      tone: 'warn',
      target: { kind: 'updates' },
    });
  });

  it('shows the version on Advanced, or that developer mode is on', () => {
    expect(describeHubRow('advanced', context, text)?.value).toBe('1.8.0');
    expect(describeHubRow('advanced', { ...context, developerMode: true }, text)?.value).toBe('settings.hub.developerOn');
  });
});

describe('the System and Connection rows', () => {
  it('word the installation health and fall back to neutral without telemetry', () => {
    expect(systemHealthLabel({ hasSystemTelemetry: false, worstTone: 'danger' }, text.t)).toBe('settings.system.telemetryUnavailable');
    expect(systemHealthLabel({ hasSystemTelemetry: true, worstTone: 'warn' }, text.t)).toBe('settings.devices.needsAttention');
    expect(systemHealthLabel({ hasSystemTelemetry: true, worstTone: 'ok' }, text.t)).toBe('settings.system.operational');
    expect(
      describeHubRow('system', { ...context, systemVitals: { hasSystemTelemetry: false, worstTone: 'danger' } }, text)?.tone,
    ).toBe('neutral');
  });

  it('give each connection status its label and tone', () => {
    expect(statusLabel('connected', text.t)).toBe('settings.status.online');
    expect(statusLabel('reauth_required', text.t)).toBe('settings.status.reauth');
    expect(connectionTone('connected')).toBe('ok');
    expect(connectionTone('reconnecting')).toBe('warn');
    expect(connectionTone('error')).toBe('danger');
    expect(connectionTone('disconnected_by_user')).toBe('neutral');
  });
});
