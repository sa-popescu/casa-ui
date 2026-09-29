import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MockEntityStateMap } from '../types/ha';
import { useDeviceCommandCoordinator } from './useDeviceCommandCoordinator';
import { useCommandFeedback } from './useCommandFeedback';
import { COMMAND_TIMEOUTS } from '../components/dashboard/mainboard/commandFeedbackModel';

/**
 * The coordinator and the feedback layer are always used together, so the tests
 * drive them together: a command goes in through `run`, and what the card would
 * show comes out through `feedbackByEntity`.
 */
function renderCommandStack(initial: { entities: MockEntityStateMap; isReliable: boolean }) {
  return renderHook(
    ({ entities, isReliable }: { entities: MockEntityStateMap; isReliable: boolean }) => {
      // No grace period here: these tests are about how a final outcome is shown.
      const coordinator = useDeviceCommandCoordinator({ entities, isReliable, slowGraceMs: 0 });
      const feedback = useCommandFeedback({ statuses: coordinator.statuses });
      return { coordinator, feedback };
    },
    { initialProps: initial },
  );
}

const LIGHT_ON: MockEntityStateMap = { 'light.kitchen': { state: 'on' } };
const LIGHT_OFF: MockEntityStateMap = { 'light.kitchen': { state: 'off' } };

type CoordinatorRun = ReturnType<typeof useDeviceCommandCoordinator>['run'];

function turnOnKitchenLight(run: CoordinatorRun, overrides: Partial<Parameters<CoordinatorRun>[0]> = {}) {
  return run({
    key: 'light-toggle',
    entityId: 'light.kitchen',
    domain: 'light',
    service: 'turn_on',
    timeoutMs: COMMAND_TIMEOUTS.light,
    send: async () => true,
    confirm: (entity) => entity?.state === 'on',
    ...overrides,
  });
}

describe('useCommandFeedback', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('confirms when the state arrives before the timeout, then decays back to idle', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'pending',
      domain: 'light',
      service: 'turn_on',
    });

    // Home Assistant reports the light on, well inside the 2.5s light budget.
    act(() => {
      vi.advanceTimersByTime(400);
    });
    stack.rerender({ entities: LIGHT_ON, isReliable: true });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('confirmed');

    // A confirmation is a tick, not a banner: it goes away on its own.
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toBeUndefined();
  });

  it('reports the command as unconfirmed when the state arrives after the timeout', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run, { timeoutMs: 800 });
    });

    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'failed',
      failure: 'unconfirmed',
    });

    // The state turning up late clears the failure, but not silently: the
    // coordinator marks the confirmation as late, and the toast layer says so.
    stack.rerender({ entities: LIGHT_ON, isReliable: true });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('confirmed');
    expect(stack.result.current.coordinator.statuses['light-toggle']).toMatchObject({
      phase: 'confirmed',
      late: true,
    });
  });

  it('keeps a never-confirmed command in failed until something replaces it', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run, { timeoutMs: 500 });
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('failed');

    // Failures do not decay. Ten minutes later it is still on the card.
    await act(async () => {
      vi.advanceTimersByTime(600_000);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('failed');

    act(() => {
      stack.result.current.feedback.acknowledge('light.kitchen');
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toBeUndefined();
  });

  it('surfaces the service error message when Home Assistant refuses the call', async () => {
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run, {
        send: async () => {
          throw new Error('Entity light.kitchen is not allowed');
        },
      });
    });

    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'failed',
      failure: 'service_error',
      errorMessage: 'Entity light.kitchen is not allowed',
    });
  });

  it('reports a disconnect mid-flight as a connection failure, not as an unconfirmed state', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('pending');

    // The socket drops while the command is still waiting for its state.
    await act(async () => {
      stack.rerender({ entities: LIGHT_OFF, isReliable: false });
    });

    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'failed',
      failure: 'connection',
    });
    // Nothing is claimed about the light itself.
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.errorMessage).toBeUndefined();
  });

  it('reports a command sent while Home Assistant is unreachable as a connection failure', async () => {
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: false });

    await act(async () => {
      expect(await turnOnKitchenLight(stack.result.current.coordinator.run)).toBe(false);
    });

    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'failed',
      failure: 'connection',
    });
  });

  it('lets a second command on the same entity replace the first without leaving a failure behind', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('pending');

    // A second tap on the same control reuses the key, so the coordinator
    // supersedes the first command. Superseding is the user's own doing, so it
    // must not surface as a failure, and the control must stay pending rather
    // than flashing an error between the two taps.
    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'pending',
      service: 'turn_on',
    });

    // Only the surviving command can fail, and it fails once.
    await act(async () => {
      vi.advanceTimersByTime(COMMAND_TIMEOUTS.light + 100);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']).toMatchObject({
      state: 'failed',
      failure: 'unconfirmed',
      service: 'turn_on',
    });
  });

  it('clears an old failure when a new command starts on the same entity', async () => {
    vi.useFakeTimers();
    const stack = renderCommandStack({ entities: LIGHT_OFF, isReliable: true });

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run, { timeoutMs: 400 });
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('failed');

    await act(async () => {
      await turnOnKitchenLight(stack.result.current.coordinator.run);
    });
    expect(stack.result.current.feedback.feedbackByEntity['light.kitchen']?.state).toBe('pending');
  });
});
