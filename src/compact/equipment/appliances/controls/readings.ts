// How an appliance page words a value: a number with its unit, and what any
// entity's state says.
import { useCallback } from 'react';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../../i18n/translations';
import type { HaEntityState } from '../../../../types/ha';
import { humanizeOption, optionLabel } from '../../../detail/DetailParts';
import type { ApplianceEntity } from '../applianceModel';
import { decimalsOf, stringAttr } from './entityValues';

/** A number as the page shows it: the step's decimals, then the unit. */
export function useFormatValue() {
  const { formatNumber } = useI18n();
  return useCallback(
    (value: number, unit?: string, step = 1) => {
      const text = formatNumber(value, { maximumFractionDigits: decimalsOf(step), minimumFractionDigits: 0 });
      // "25°" and "55%" sit on the number; the other units after a space.
      if (unit === '°' || unit === '%') return `${text}${unit}`;
      return unit ? `${text} ${unit}` : text;
    },
    [formatNumber],
  );
}

const BINARY_KEYS: Record<string, [TranslationKey, TranslationKey]> = {
  problem: ['equipment.binary.problem.on', 'equipment.binary.problem.off'],
  door: ['equipment.binary.door.on', 'equipment.binary.door.off'],
  connectivity: ['equipment.binary.connectivity.on', 'equipment.binary.connectivity.off'],
};

/** What a reading says, in words: a number with its unit, a time, an option. */
export function useReading() {
  const { t, formatDate } = useI18n();
  const format = useFormatValue();
  return useCallback(
    (entity: ApplianceEntity, state: HaEntityState | undefined): string => {
      if (!state || state.state === 'unavailable') return t('equipment.value.unavailable');
      if (state.state === 'unknown' || state.state === '') return t('equipment.value.unknown');
      const deviceClass = entity.deviceClass ?? stringAttr(state, 'device_class');
      if (entity.domain === 'binary_sensor') {
        const keys = deviceClass ? BINARY_KEYS[deviceClass] : undefined;
        if (keys) return t(state.state === 'on' ? keys[0] : keys[1]);
        return t(state.state === 'on' ? 'equipment.state.on' : 'equipment.state.off');
      }
      if (entity.domain === 'event' || deviceClass === 'timestamp') {
        const at = Date.parse(state.state);
        if (!Number.isFinite(at)) return state.state;
        const type = stringAttr(state, 'event_type');
        const when = formatDate(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return entity.domain === 'event' && type ? `${humanizeOption(type)} · ${when}` : when;
      }
      if (entity.domain === 'update') {
        const installed = stringAttr(state, 'installed_version');
        const latest = stringAttr(state, 'latest_version');
        if (state.state === 'on' && latest) return t('equipment.value.updateAvailable', { version: latest });
        return installed ? t('equipment.value.upToDate', { version: installed }) : t('equipment.value.unknown');
      }
      const numeric = Number(state.state);
      const unit = stringAttr(state, 'unit_of_measurement');
      if (state.state.trim() !== '' && Number.isFinite(numeric)) return format(numeric, unit, numeric % 1 === 0 ? 1 : 0.1);
      return optionLabel(state.state, t);
    },
    [format, formatDate, t],
  );
}
