import { describe, expect, it } from 'vitest';
import { buildSensorHeroPresentation } from './sensorHeroModel';
import { translateForLocale } from '../../i18n/I18nProvider';

// The model takes a translator so it never hardcodes a language; the tests use
// the English catalog directly.
const t = (key: Parameters<typeof translateForLocale>[1]) => translateForLocale('en', key);

describe('buildSensorHeroPresentation', () => {
  it('maps humidity to its real percentage, qualitative status and latest hourly trend', () => {
    const presentation = buildSensorHeroPresentation({
      value: 45,
      unit: '%',
      deviceClass: 'humidity',
      history: [41, 42, 43, 45],
    }, t, 'en');

    expect(presentation.progress).toBe(0.45);
    expect(presentation.status).toEqual({ label: 'Optimal', tone: 'good' });
    expect(presentation.trend).toEqual({
      direction: 'up',
      label: '↑ 4.7% in the last hour',
    });
  });

  it('does not invent a qualitative status for an unknown sensor class', () => {
    const presentation = buildSensorHeroPresentation({
      value: 12,
      unit: 'unità',
      deviceClass: 'custom',
      history: [10, 11],
    }, t, 'en');

    expect(presentation.status).toBeUndefined();
    expect(presentation.progress).toBeGreaterThan(0);
    expect(presentation.trend?.direction).toBe('up');
  });

  it('uses a configured textual status but ignores the sensor value repeated as status', () => {
    expect(buildSensorHeroPresentation({ value: 45, status: 'Comfort' }, t, 'en').status).toEqual({
      label: 'Comfort',
      tone: 'neutral',
    });
    expect(buildSensorHeroPresentation({ value: 45, status: '45 %' }, t, 'en').status).toBeUndefined();
  });
});
