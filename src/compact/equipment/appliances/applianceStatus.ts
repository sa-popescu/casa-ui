import { useCallback, useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { consumableState, type ReplacedDates } from '../consumables/consumableModel';
import { useConsumableTexts } from '../consumables/useConsumableTexts';
import { statusLineParts, type StatusTools } from '../status/statusLineModel';
import { stringAttr, useFormatValue } from './applianceControls';
import { useOptionLabel } from './AppliancePanels';
import { applianceAttention, isApplianceActive, type Appliance } from './applianceModel';
import { useProfileText } from './useProfileText';

/**
 * What a card and a page header say about an appliance in one line: what
 * needs someone when something does (a problem it reports, then a
 * consumable that is due), else its status line (its own, or its kind's:
 * status/statusLineModel.ts).
 */

const ATTENTION_KEYS: Array<[RegExp, TranslationKey]> = [
  [/low.?water|water.?lack/i, 'equipment.attention.lowWater'],
  [/tank.?lifted/i, 'equipment.attention.tankLifted'],
  [/door|u[sș][aă]/i, 'equipment.attention.doorOpen'],
  [/overload/i, 'equipment.attention.overloaded'],
];

export type ApplianceStatus = {
  line: string;
  // The number the card shows large: a temperature, a humidity.
  value: string | null;
  active: boolean;
  attention: string | null;
};

/** How a status line says things in the language on screen. */
export function useStatusTools(): StatusTools {
  const { t, formatDate } = useI18n();
  const label = useOptionLabel();
  const format = useFormatValue();
  const text = useProfileText();
  return useMemo(
    () => ({ t, label, format, text, formatTime: (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' }) }),
    [format, formatDate, label, t, text],
  );
}

export function useApplianceStatus() {
  const { t } = useI18n();
  const tools = useStatusTools();
  const consumableWords = useConsumableTexts();
  return useCallback(
    // When the consumables were replaced comes from the sensor of the integration (consumables/consumableModel.ts).
    (appliance: Appliance, states: HaEntityStateMap, consumableDates: ReplacedDates = {}): ApplianceStatus => {
      const attentionIds = applianceAttention(appliance, states);
      const attentionEntity = attentionIds[0] ? appliance.entities.find((entity) => entity.entityId === attentionIds[0]) : undefined;
      let attention: string | null = null;
      if (attentionIds[0] && attentionIds[0] === appliance.primaryEntityId) attention = t('equipment.attention.unavailable');
      else if (attentionEntity) {
        const text = `${attentionEntity.originalName} ${attentionEntity.entityId}`;
        const key = ATTENTION_KEYS.find(([pattern]) => pattern.test(text))?.[1];
        const description = stringAttr(states[attentionEntity.entityId], 'description');
        attention = key ? t(key) : description && description !== 'ok' ? `${attentionEntity.label}: ${description}` : t('equipment.attention.problem', { name: attentionEntity.label });
      }
      if (attention === null && appliance.consumables.length > 0) {
        const now = Date.now();
        for (const resolved of appliance.consumables) {
          attention = consumableWords.attention(tools.text(resolved.consumable.label), consumableState(resolved, appliance.id, consumableDates, states, now), now);
          if (attention) break;
        }
      }
      const { parts, value } = statusLineParts(appliance.statusLine, appliance, states, tools);
      return {
        line: attention ?? parts.join(' · '),
        value,
        active: isApplianceActive(appliance, states),
        attention,
      };
    },
    [consumableWords, t, tools],
  );
}
