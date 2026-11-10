import { useCallback } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { stringAttr, useFormatValue } from './applianceControls';
import { useOptionLabel } from './AppliancePanels';
import { applianceAttention, isApplianceActive, type Appliance } from './applianceModel';
import { STATUS_PRESETS, type StatusTools } from './statusPresets';

/**
 * What a card and a page header say about an appliance in one line: what
 * needs someone when something does, else the line of the profile's status
 * preset (statusPresets.ts).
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

export function useApplianceStatus() {
  const { t, formatDate } = useI18n();
  const label = useOptionLabel();
  const format = useFormatValue();
  return useCallback(
    (appliance: Appliance, states: HaEntityStateMap): ApplianceStatus => {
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
      const tools: StatusTools = {
        t,
        label,
        format,
        formatTime: (ms) => formatDate(ms, { hour: '2-digit', minute: '2-digit' }),
      };
      const preset = STATUS_PRESETS[appliance.profile.status as keyof typeof STATUS_PRESETS] ?? STATUS_PRESETS.generic;
      const { parts, value } = preset(appliance, states, tools);
      return {
        line: attention ?? parts.filter(Boolean).join(' · '),
        value,
        active: isApplianceActive(appliance, states),
        attention,
      };
    },
    [format, formatDate, label, t],
  );
}
