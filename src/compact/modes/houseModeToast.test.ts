import { describe, expect, it } from 'vitest';
import { translateForLocale } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HouseModeActivation } from '../../services/houseModes';
import { HOUSE_MODE_TOAST_GROUP, houseModeErrorToastDraft, houseModeToastDraft } from './houseModeToast';

const t = (key: TranslationKey, params?: Record<string, string | number>) => translateForLocale('ro', key, params);
const names: Record<string, string> = { 'light.hol': 'Lumină hol', 'climate.acgree': 'AC sufragerie' };
const resolveName = (entityId: string) => names[entityId] ?? entityId;

function result(overrides: Partial<HouseModeActivation> = {}): HouseModeActivation {
  return {
    modeId: 'away',
    modeName: 'Plecat',
    status: 'ok',
    calls: 3,
    succeeded: 3,
    failed: 0,
    failures: [],
    skipped: 0,
    pending: 0,
    startedAt: '2026-09-30T20:00:00+00:00',
    finishedAt: '2026-09-30T20:00:01+00:00',
    source: 'user',
    trigger: null,
    userName: 'Andrei',
    ...overrides,
  };
}

describe('house mode toasts', () => {
  it('says the house is in the mode', () => {
    const draft = houseModeToastDraft(result(), 'Plecat', resolveName, t);
    expect(draft).toMatchObject({ tone: 'success', title: 'Casa e în modul Plecat', group: HOUSE_MODE_TOAST_GROUP });
    expect(draft.message).toBeUndefined();
  });

  it('names what failed', () => {
    const draft = houseModeToastDraft(
      result({
        status: 'partial',
        succeeded: 1,
        failed: 2,
        failures: [
          { action: 0, kind: 'lights', entityId: 'light.hol', error: 'timeout' },
          { action: 1, kind: 'climate', entityId: 'climate.acgree', error: 'offline' },
        ],
      }),
      'Plecat',
      resolveName,
      t,
    );
    expect(draft.tone).toBe('failure');
    expect(draft.title).toBe('Plecat: 2 acțiuni nu au mers');
    expect(draft.message).toBe('Nu au mers: Lumină hol, AC sufragerie');
  });

  it('counts the failures beyond the first three', () => {
    const failures = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ action: 0, kind: 'lights', entityId: `light.${id}`, error: 'x' }));
    const draft = houseModeToastDraft(result({ status: 'failed', succeeded: 0, failed: 5, failures }), 'Noapte', resolveName, t);
    expect(draft.title).toBe('Modul Noapte nu a mers');
    expect(draft.message).toBe('Nu au mers: light.a, light.b, light.c și încă 2');
  });

  it('says when some actions are still running', () => {
    const draft = houseModeToastDraft(result({ status: 'running', pending: 2 }), 'Plecat', resolveName, t);
    expect(draft).toMatchObject({ tone: 'info', message: 'Unele acțiuni încă rulează.' });
  });

  it('explains a request that failed', () => {
    expect(houseModeErrorToastDraft('away', 'Plecat', 'offline', t)).toMatchObject({
      tone: 'failure',
      title: 'Nu am putut activa modul Plecat',
      message: 'Home Assistant nu e conectat.',
    });
    expect(houseModeErrorToastDraft('away', 'Plecat', 'unsupported', t).message).toContain('Actualizează integrarea');
  });
});
