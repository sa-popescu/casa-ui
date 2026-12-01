import { describe, expect, it } from 'vitest';
import { isRawDeviceReport, wordActivityMessage, wordActivityState } from './activityPresentation';

const labelOf = (entityId: string) => (entityId === 'binary_sensor.ikea_wireless_motion_01' ? 'Senzor hol' : entityId);

describe('the history in words, not in Home Assistant English', () => {
  it("words an automation's trigger with the entity's name", () => {
    expect(
      wordActivityMessage({ domain: 'automation', message: 'triggered by state of binary_sensor.ikea_wireless_motion_01' }, labelOf),
    ).toEqual({ key: 'activity.message.triggeredByState', params: { name: 'Senzor hol' } });
    expect(wordActivityMessage({ domain: 'automation', message: 'triggered by time pattern' }, labelOf)).toEqual({
      key: 'activity.message.triggeredByTimePattern',
    });
    expect(wordActivityMessage({ domain: 'automation', message: "triggered by event 'zha_event'" }, labelOf)).toEqual({
      key: 'activity.message.triggeredByEvent',
      params: { event: 'zha_event' },
    });
    expect(wordActivityMessage({ domain: 'automation', message: 'triggered by something new' }, labelOf)).toEqual({
      key: 'activity.message.triggered',
    });
  });

  it("leaves out Zigbee's raw reports and names a remote's button", () => {
    const raw = "Attribute Updated event was fired with arguments: {'attribute_id': 0}";
    expect(wordActivityMessage({ domain: 'zha', message: raw }, labelOf)).toBeNull();
    expect(isRawDeviceReport({ message: raw })).toBe(true);
    expect(wordActivityMessage({ domain: 'zha', message: 'Remote Button Short Press - Turn Off event was fired' }, labelOf)).toEqual({
      key: 'activity.message.button',
      params: { button: 'Remote Button Short Press - Turn Off' },
    });
  });

  it('keeps a message it does not know as written', () => {
    expect(wordActivityMessage({ domain: 'binary_sensor', message: 'tableta Lenovo, încercarea 1' }, labelOf)).toEqual({
      text: 'tableta Lenovo, încercarea 1',
    });
  });

  it('shows a moment in local time and an update in words', () => {
    const format = (ms: number) => `@${ms}`;
    expect(wordActivityState({ domain: 'sensor', state: '2026-12-01T21:33:00+00:00' }, format)).toEqual({
      text: `@${Date.parse('2026-12-01T21:33:00Z')}`,
    });
    expect(wordActivityState({ domain: 'update', state: 'off' }, format)).toEqual({ key: 'activity.state.upToDate' });
    expect(wordActivityState({ domain: 'update', state: 'on' }, format)).toEqual({ key: 'activity.state.updateAvailable' });
    expect(wordActivityState({ domain: 'light', state: 'on' }, format)).toEqual({ key: 'activity.state.on' });
    expect(wordActivityState({ domain: 'sensor', state: '21.5' }, format)).toEqual({ text: '21.5' });
  });
});
