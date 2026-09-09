import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SwitchCardView } from './SwitchCardView';
import { LockCardView } from './LockCardView';
import { buildSwitchCardModel } from './switchCardModel';
import { buildLockCardModel } from './lockCardModel';
import { COMMAND_FEEDBACK_ATTRIBUTE_KEY, type CommandFeedbackEntry } from '../dashboard/mainboard/commandFeedbackModel';
import type { Widget } from '../../types/dashboardModels';

/**
 * What the cards do with the command machine's four states. The machine itself
 * is covered in src/hooks/useCommandFeedback.test.tsx; these are the promises
 * the surfaces make at the point of touch.
 */

function feedback(overrides: Partial<CommandFeedbackEntry>): CommandFeedbackEntry {
  return {
    entityId: 'switch.desk',
    key: 'switch-toggle:switch.desk',
    state: 'failed',
    domain: 'switch',
    service: 'turn_on',
    startedAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const switchWidget = {
  id: 'w1',
  kind: 'switch',
  title: 'Desk lamp',
  entityId: 'switch.desk',
  status: 'off',
  isOn: false,
} as unknown as Widget;

const lockWidget = {
  id: 'w2',
  kind: 'lock',
  title: 'Front door',
  entityId: 'lock.front',
  status: 'unlocked',
} as unknown as Widget;

describe('command feedback on the cards', () => {
  afterEach(cleanup);

  it('refuses a second tap while a switch command is still pending', () => {
    const onToggle = vi.fn();
    const model = buildSwitchCardModel({
      widget: switchWidget,
      locale: 'en',
      liveEntity: {
        state: 'off',
        rawAttributes: {
          [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: feedback({ state: 'pending' }),
        },
      },
    });
    expect(model.pending).toBe(true);
    // The switch still reports off, so the card still shows off.
    expect(model.isOn).toBe(false);

    const { container } = render(
      <SwitchCardView
        model={model}
        isSelected={false}
        isEditMode={false}
        onToggle={onToggle}
        onOpen={() => undefined}
      />,
    );

    const surface = container.querySelector('[role="switch"]') as HTMLElement;
    fireEvent.click(surface);
    expect(onToggle).not.toHaveBeenCalled();
    expect(surface.getAttribute('aria-disabled')).toBe('true');
    expect(surface.getAttribute('aria-busy')).toBe('true');
  });

  it('marks a switch unavailable before the tap when Home Assistant is unreachable', () => {
    const onToggle = vi.fn();
    const model = buildSwitchCardModel({
      widget: switchWidget,
      locale: 'en',
      liveEntity: { state: 'off' },
    });

    const { container, getByText } = render(
      <SwitchCardView
        model={model}
        isSelected={false}
        isEditMode={false}
        isConnectionDown
        onToggle={onToggle}
        onOpen={() => undefined}
      />,
    );

    expect(getByText('Unavailable')).toBeTruthy();
    const surface = container.querySelector('[role="switch"]') as HTMLElement;
    fireEvent.click(surface);
    expect(onToggle).not.toHaveBeenCalled();
    expect(surface.getAttribute('title')).toBe('Unavailable, Home Assistant is unreachable.');
  });

  it('gives each failure kind its own words', () => {
    const render_ = (entry: CommandFeedbackEntry) => {
      const model = buildSwitchCardModel({
        widget: switchWidget,
        locale: 'en',
        liveEntity: { state: 'off', rawAttributes: { [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: entry } },
      });
      return render(
        <SwitchCardView
          model={model}
          isSelected={false}
          isEditMode={false}
          onToggle={() => undefined}
          onOpen={() => undefined}
        />,
      );
    };

    expect(
      render_(feedback({ failure: 'connection' })).getByText(
        'The command was not sent. Home Assistant is unreachable.',
      ),
    ).toBeTruthy();
    cleanup();

    expect(
      render_(feedback({ failure: 'service_error', errorMessage: 'not allowed' })).getByText(
        'Home Assistant refused the command: not allowed',
      ),
    ).toBeTruthy();
    cleanup();

    expect(
      render_(feedback({ failure: 'unconfirmed' })).getByText(
        'The command was sent, but the state never followed. What the device did is unknown.',
      ),
    ).toBeTruthy();
  });

  it('never calls a lock locked until the lock says so', () => {
    const model = buildLockCardModel(
      lockWidget,
      {
        state: 'unlocked',
        rawAttributes: {
          // The pending attribute records that a lock command is in flight.
          __dashboard_pending_lock: 'lock',
        },
      },
      'en',
    );

    expect(model.isPending).toBe(true);
    expect(model.isLocked).toBe(false);
    expect(model.primaryAction).toBe('none');
  });

  it('spells out an unconfirmed lock as a security fact, not a chip', () => {
    const model = buildLockCardModel(
      lockWidget,
      {
        state: 'unlocked',
        rawAttributes: {
          [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: feedback({
            entityId: 'lock.front',
            key: 'lock:lock.front',
            domain: 'lock',
            service: 'lock',
            failure: 'unconfirmed',
          }),
        },
      },
      'en',
    );

    const { getByText } = render(
      <LockCardView
        model={model}
        layoutVariant="standard"
        isSelected={false}
        isEditMode={false}
        holdProgress={0}
        isHolding={false}
        isSuccessPulse={false}
        onOpen={() => undefined}
        onPrimaryAction={() => undefined}
        onStartHold={() => undefined}
        onEndHold={() => undefined}
        onResetHold={() => undefined}
      />,
    );

    expect(
      getByText('The lock did not confirm. Do not assume the door is secure, check it.'),
    ).toBeTruthy();
  });

  it('closes the lock control while a lock command is in flight', () => {
    const onPrimaryAction = vi.fn();
    const model = buildLockCardModel(
      lockWidget,
      {
        state: 'unlocked',
        rawAttributes: {
          [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: feedback({
            entityId: 'lock.front',
            key: 'lock:lock.front',
            state: 'pending',
            domain: 'lock',
            service: 'lock',
          }),
        },
      },
      'en',
    );
    expect(model.isPending).toBe(true);

    const { container } = render(
      <LockCardView
        model={model}
        layoutVariant="standard"
        isSelected={false}
        isEditMode={false}
        holdProgress={0}
        isHolding={false}
        isSuccessPulse={false}
        onOpen={() => undefined}
        onPrimaryAction={onPrimaryAction}
        onStartHold={() => undefined}
        onEndHold={() => undefined}
        onResetHold={() => undefined}
      />,
    );

    const control = container.querySelector('.lock-card__control') as HTMLButtonElement;
    expect(control.disabled).toBe(true);
    fireEvent.click(control);
    expect(onPrimaryAction).not.toHaveBeenCalled();
  });
});
