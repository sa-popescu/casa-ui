// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { translateForLocale } from '../../../i18n/I18nProvider';
import type { Translate } from '../consumptionFormat';
import { resolveSmartInsight, SMART_INSIGHT_VISUALS } from './smartInsightModel';

const t: Translate = (key, parameters) => translateForLocale('en', key, parameters);

describe('the consumption status line', () => {
  it('says it is loading only while nothing has been read yet', () => {
    expect(resolveSmartInsight(t, false, true)).toEqual({ text: t('consumption.insight.loading'), status: 'loading' });
    expect(resolveSmartInsight(t, true, true)).toEqual({ text: t('consumption.insight.liveReadings'), status: 'live' });
  });

  it('points at the setup when nothing reports a value', () => {
    expect(resolveSmartInsight(t, false, false)).toEqual({ text: t('consumption.insight.noData'), status: 'setup' });
  });

  it('colours every state from the theme tokens', () => {
    for (const visual of Object.values(SMART_INSIGHT_VISUALS)) {
      expect(visual.textClassName).toMatch(/var\(--ui-/);
      expect(visual.dotClassName).toMatch(/var\(--ui-/);
    }
  });
});
