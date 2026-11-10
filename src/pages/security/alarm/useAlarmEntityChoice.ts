/**
 * Which alarm panel the Security page drives: the panels Home Assistant has,
 * the one in use, and the choices for the settings dropdown.
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';

export function useAlarmEntityChoice({
  alarmEntityOptions,
  haStates,
  configuredAlarmEntityId,
}: {
  alarmEntityOptions: string[];
  haStates: HaEntityStateMap;
  configuredAlarmEntityId: string;
}) {
  const { locale } = useI18n();

  const availableAlarmEntities = useMemo(
    () => (alarmEntityOptions.length > 0 ? [...new Set(alarmEntityOptions)] : Object.keys(haStates).filter((id) => id.startsWith('alarm_control_panel.'))).sort((a, b) => a.localeCompare(b, locale)),
    [alarmEntityOptions, haStates, locale],
  );
  // A configured alarm that no longer exists falls back to the first one Home
  // Assistant offers. That fallback is only shown, never saved, so the house
  // keeps a deliberate choice rather than whatever happened to be listed first.
  const selectedAlarmEntityId = useMemo(() => {
    if (availableAlarmEntities.length === 0) return configuredAlarmEntityId;
    return configuredAlarmEntityId && availableAlarmEntities.includes(configuredAlarmEntityId)
      ? configuredAlarmEntityId
      : availableAlarmEntities[0];
  }, [availableAlarmEntities, configuredAlarmEntityId]);
  const alarmDropdownOptions = useMemo(
    () =>
      availableAlarmEntities.map((entityId) => ({
        id: entityId,
        name: `${haStates[entityId]?.rawAttributes?.friendly_name ?? ''}`.trim() || entityId,
      })),
    [availableAlarmEntities, haStates],
  );

  return { availableAlarmEntities, selectedAlarmEntityId, alarmDropdownOptions };
}
