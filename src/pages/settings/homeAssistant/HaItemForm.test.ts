import { describe, expect, it } from 'vitest';
import { isValidHaCollectionMessage } from '../../../services/haCollectionsProtocol';
import { collectionFields } from './haCollectionForms';
import { buildHaPayload, initialFormValues } from './HaItemForm';

const t = (key: string) => key;

describe('the Home Assistant item form', () => {
  it('builds a new number helper the bridge lets through', () => {
    const fields = collectionFields('input_number', t as never);
    const values = { ...initialFormValues(fields, null), name: ' Target ', min: '16', max: '28,5', step: '0.5', mode: 'slider' };
    const built = buildHaPayload(fields, values, null);
    expect(built).toEqual({ payload: { name: 'Target', min: 16, max: 28.5, step: 0.5, mode: 'slider' } });
    if ('payload' in built) expect(isValidHaCollectionMessage({ type: 'input_number/create', ...built.payload })).toBe(true);
  });

  it('names a field that cannot be read or is missing', () => {
    const fields = collectionFields('zone', t as never);
    const missing = buildHaPayload(fields, { ...initialFormValues(fields, null), name: 'Work', latitude: '44.4' }, null);
    expect('invalid' in missing && missing.invalid.key).toBe('longitude');
    const wrong = buildHaPayload(fields, { ...initialFormValues(fields, null), name: 'Work', latitude: 'north', longitude: '26' }, null);
    expect('invalid' in wrong && wrong.invalid.key).toBe('latitude');
  });

  it('sends only what changed, and a timer duration as Home Assistant writes it', () => {
    const fields = collectionFields('timer', t as never);
    const item = { id: 'laundry', name: 'Laundry', duration: '0:30:00', restore: false };
    const values = { ...initialFormValues(fields, item), duration: '1:15:00' };
    expect(buildHaPayload(fields, values, initialFormValues(fields, item))).toEqual({ payload: { duration: '01:15:00' } });
    expect(buildHaPayload(fields, initialFormValues(fields, item), initialFormValues(fields, item))).toEqual({ payload: {} });
  });

  it('turns option lines into a clean list', () => {
    const fields = collectionFields('input_select', t as never);
    const built = buildHaPayload(fields, { ...initialFormValues(fields, null), name: 'Mode', options: ['Home', ' Away ', '', 'Home'] }, null);
    expect(built).toEqual({ payload: { name: 'Mode', options: ['Home', 'Away'] } });
  });
});
