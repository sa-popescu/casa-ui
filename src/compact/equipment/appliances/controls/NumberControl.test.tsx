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

function renderControl(state: HaEntityState) {
  const run = vi.fn(async () => true);
  render(
    <I18nProvider>
      <ul>
        <NumberControl entity={entity} state={state} run={run} />
      </ul>
    </I18nProvider>,
  );
  return run;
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
