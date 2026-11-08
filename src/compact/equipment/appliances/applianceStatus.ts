import { useCallback } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { isOff, numberAttr, stringAttr, useFormatValue } from './applianceControls';
import { useOptionLabel } from './AppliancePanels';
import { applianceAttention, findEntity, isApplianceActive, type Appliance } from './applianceModel';

/** What a card and a page header say about an appliance in one line. */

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
      const primary = appliance.primaryEntityId ? states[appliance.primaryEntityId] : undefined;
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
      const onOff = (on: boolean) => t(on ? 'equipment.state.on' : 'equipment.state.off');
      const parts: string[] = [];
      let value: string | null = null;
      switch (appliance.kind) {
        case 'climate': {
          const current = numberAttr(primary, 'current_temperature');
          const target = numberAttr(primary, 'temperature');
          parts.push(isOff(primary?.state) ? onOff(false) : label(primary!.state));
          const fan = stringAttr(primary, 'fan_mode');
          if (!isOff(primary?.state) && fan) parts.push(t('equipment.status.fan', { value: label(fan) }));
          if (current !== undefined) parts.push(t('equipment.climate.room', { value: format(current, '°', 0.1) }));
          value = target !== undefined ? format(target, '°', 0.5) : null;
          break;
        }
        case 'humidifier': {
          const target = numberAttr(primary, 'humidity');
          const current = numberAttr(primary, 'current_humidity');
          const mode = stringAttr(primary, 'mode');
          parts.push(onOff(!isOff(primary?.state)));
          if (!isOff(primary?.state) && mode) parts.push(label(mode));
          if (target !== undefined) parts.push(t('equipment.status.target', { value: `${target}%` }));
          value = current !== undefined ? `${current}%` : null;
          break;
        }
        case 'fan': {
          const percentage = numberAttr(primary, 'percentage');
          parts.push(onOff(!isOff(primary?.state)));
          if (!isOff(primary?.state) && percentage !== undefined) parts.push(`${Math.round(percentage)}%`);
          const light = appliance.entities.find((entity) => entity.domain === 'light' && !entity.hidden);
          if (light) parts.push(t(states[light.entityId]?.state === 'on' ? 'equipment.status.lightOn' : 'equipment.status.lightOff'));
          break;
        }
        case 'tv': {
          const on = !isOff(primary?.state);
          parts.push(onOff(on));
          const source = stringAttr(primary, 'source') ?? stringAttr(primary, 'app_name');
          if (on && source) parts.push(source);
          break;
        }
        case 'fridge': {
          const door = appliance.entities.find((entity) => entity.domain === 'binary_sensor' && entity.deviceClass === 'door');
          if (door) parts.push(t(states[door.entityId]?.state === 'on' ? 'equipment.attention.doorOpen' : 'equipment.status.doorClosed'));
          const temperature = Number(primary?.state);
          value = Number.isFinite(temperature) ? format(temperature, '°', 1) : null;
          break;
        }
        case 'feeder': {
          const status = findEntity(appliance, 'sensor', /stare|status|state/i);
          const last = findEntity(appliance, 'sensor', /last/i);
          const statusState = status ? states[status.entityId]?.state : undefined;
          if (statusState && statusState !== 'unknown') parts.push(label(statusState));
          const lastValue = last ? states[last.entityId]?.state : undefined;
          if (lastValue && Number.isFinite(Number(lastValue))) parts.push(t('equipment.status.lastMeal', { count: Number(lastValue) }));
          break;
        }
        case 'litter': {
          const uses = findEntity(appliance, 'sensor', /daily.?uses|utiliz/i);
          const presence = findEntity(appliance, 'event', /presence/i);
          const count = Number(uses ? states[uses.entityId]?.state : Number.NaN);
          if (Number.isFinite(count)) parts.push(t('equipment.status.visits', { count }));
          const lastVisit = presence ? Date.parse(states[presence.entityId]?.state ?? '') : Number.NaN;
          if (Number.isFinite(lastVisit)) parts.push(t('equipment.status.lastVisit', { time: formatDate(lastVisit, { hour: '2-digit', minute: '2-digit' }) }));
          break;
        }
        case 'plug': {
          const power = appliance.entities.find((entity) => entity.domain === 'sensor' && entity.deviceClass === 'power');
          const watts = Number(power ? states[power.entityId]?.state : Number.NaN);
          if (primary) parts.push(onOff(!isOff(primary.state)));
          if (Number.isFinite(watts)) parts.push(format(watts, 'W', watts < 10 ? 0.1 : 1));
          const autoOff = findEntity(appliance, 'switch', /auto.?off.?enabled/i);
          const minutes = findEntity(appliance, 'number', /turn.?off.?in|auto.?off/i);
          if (autoOff && states[autoOff.entityId]?.state === 'on' && minutes) {
            parts.push(t('equipment.status.autoOff', { count: Number(states[minutes.entityId]?.state) || 0 }));
          }
          break;
        }
        default: {
          if (primary) parts.push(label(primary.state));
        }
      }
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
