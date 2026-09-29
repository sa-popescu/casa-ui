import { describe, expect, it } from 'vitest';
import { COMMAND_FEEDBACK_ATTRIBUTE_KEY } from '../../components/dashboard/mainboard/commandFeedbackModel';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import { describeTile } from './tileModel';

const t = (key: string) => key;
const format = (value: number) => String(value);

function widget(kind: Widget['kind'], entityId: string): Widget {
  return { id: entityId, kind, title: entityId, entityId, status: '', isOn: false, layout: { i: entityId, x: 0, y: 0, w: 1, h: 1 } } as Widget;
}

function withFeedback(entity: MockEntityState, feedback: Record<string, unknown>): MockEntityState {
  return { ...entity, rawAttributes: { ...(entity.rawAttributes ?? {}), [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: feedback } };
}

const feedbackBase = { entityId: 'switch.fridge', key: 'k', domain: 'switch', service: 'turn_on', startedAt: 0, updatedAt: 1_000 };

describe('describeTile', () => {
  it('gives locks and entrance covers no icon toggle', () => {
    expect(describeTile(widget('lock', 'lock.front'), { state: 'locked' }, t, format).toggle).toBeNull();
    const garage = { state: 'closed', rawAttributes: { device_class: 'garage' } };
    expect(describeTile(widget('cover', 'cover.garage'), garage, t, format).toggle).toBeNull();
    const blind = { state: 'closed', rawAttributes: { device_class: 'blind' } };
    expect(describeTile(widget('cover', 'cover.blind'), blind, t, format).toggle).toBe('cover');
  });

  it('says loading or offline instead of unavailable when the states cannot be trusted', () => {
    expect(describeTile(widget('light', 'light.a'), undefined, t, format, 'loading')).toMatchObject({
      status: 'compact.state.loading',
      unavailable: false,
      toggle: null,
    });
    expect(describeTile(widget('light', 'light.a'), undefined, t, format, 'offline').status).toBe('compact.state.offline');
    expect(describeTile(widget('light', 'light.a'), undefined, t, format).unavailable).toBe(true);
  });

  it('shows a tap in flight, a slow device and a failure', () => {
    const off = { state: 'off' };
    expect(describeTile(widget('switch', 'switch.fridge'), withFeedback(off, { ...feedbackBase, state: 'pending' }), t, format).command).toBe('pending');
    const slow = describeTile(widget('switch', 'switch.fridge'), withFeedback(off, { ...feedbackBase, state: 'pending', slow: true }), t, format);
    expect(slow).toMatchObject({ command: 'slow', status: 'compact.command.slow' });
    const failed = describeTile(
      widget('switch', 'switch.fridge'),
      withFeedback(off, { ...feedbackBase, state: 'failed', failure: 'unconfirmed' }),
      t,
      format,
      'connected',
      30_000,
    );
    expect(failed).toMatchObject({ command: 'failed', status: 'compact.command.failedUnconfirmed', tone: 'warning' });
  });

  it('lets an old failure give way to the device\'s own state', () => {
    const old = describeTile(
      widget('switch', 'switch.fridge'),
      withFeedback({ state: 'on' }, { ...feedbackBase, state: 'failed', failure: 'unconfirmed' }),
      t,
      format,
      'connected',
      120_000,
    );
    expect(old.command).toBeUndefined();
  });
});
