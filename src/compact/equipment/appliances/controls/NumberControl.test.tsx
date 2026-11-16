// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../../i18n/I18nProvider';
import type { HaEntityState } from '../../../../types/ha';
import type { ApplianceEntity } from '../applianceModel';
import { NumberControl } from './NumberControl';

const entity = {
  entityId: 'number.feeder_interval',
  domain: 'number',
  label: 'Interval',
  originalName: 'Interval',
} as ApplianceEntity;

// A long range, so the control is a field with a Save button.
function longRange(state: string): HaEntityState {
  return { state, rawAttributes: { min: 1, max: 65536, step: 1 } } as HaEntityState;
}

function renderControl(state: HaEntityState, shown: ApplianceEntity = entity) {
  const run = vi.fn(async () => true);
  render(
    <I18nProvider>
      <ul>
        <NumberControl entity={shown} state={state} run={run} />
      </ul>
    </I18nProvider>,
  );
  return run;
}

// "Sensitivity" in the name makes it a value that asks before it changes.
const sensitivity = {
  entityId: 'number.motion_sensitivity',
  domain: 'number',
  label: 'Sensitivity',
  originalName: 'Motion sensitivity',
} as ApplianceEntity;

function shortRange(state: string, mode?: string): HaEntityState {
  return { state, rawAttributes: { min: 0, max: 10, step: 1, ...(mode ? { mode } : {}) } } as HaEntityState;
}

afterEach(cleanup);

describe('NumberControl with a long range', () => {
  it('sends nothing for an empty field when the value is not known', () => {
    const run = renderControl(longRange('unknown'));
    const save = screen.getByRole('button') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const form = save.closest('form');
    if (!form) throw new Error('the field has no form');
    fireEvent.submit(form);
    expect(run).not.toHaveBeenCalled();
  });

  it('sends the typed value', () => {
    const run = renderControl(longRange('30'));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button'));
    expect(run).toHaveBeenCalledWith('number', 'set_value', { entity_id: 'number.feeder_interval', value: 45 });
  });
});

describe('NumberControl with a sensitive value', () => {
  it('asks before a step with the buttons, and sends on Apply', () => {
    const run = renderControl(shortRange('5'), sensitivity);

    fireEvent.click(screen.getByRole('button', { name: 'More Sensitivity' }));

    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Set Sensitivity to 6?');
    // While it asks, the buttons make way for the question.
    expect(screen.queryByRole('button', { name: 'More Sensitivity' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('number', 'set_value', { entity_id: 'number.motion_sensitivity', value: 6 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends nothing when the question is cancelled', () => {
    const run = renderControl(shortRange('5'), sensitivity);

    fireEvent.click(screen.getByRole('button', { name: 'Less Sensitivity' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Less Sensitivity' })).toBeTruthy();
  });

  it('asks under the slider, which stays in place, and sends on Apply', () => {
    const run = renderControl(shortRange('5', 'slider'), sensitivity);
    const slider = screen.getByRole('slider', { name: 'Sensitivity' });

    fireEvent.change(slider, { target: { value: '8' } });
    fireEvent.blur(slider);

    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Set Sensitivity to 8?');
    expect(screen.getByRole('slider', { name: 'Sensitivity' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(run).toHaveBeenCalledWith('number', 'set_value', { entity_id: 'number.motion_sensitivity', value: 8 });
  });
});
