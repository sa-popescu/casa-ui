// The Entities page: every Home Assistant entity, searchable.

import SettingsEntitiesList from '../../../components/settings/SettingsEntitiesList';
import { useI18n } from '../../../i18n/I18nProvider';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';

export function EntitiesPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  return (
    <SettingsDetailShell
      title={t('settings.entities.title')}
      subtitle={t('settings.entities.subtitle')}
      onBack={() => onNavigate('/settings')}
    >
      <SettingsEntitiesList
        haStates={house.states}
        entityRegistry={house.entityRegistry}
        deviceRegistry={house.deviceRegistry}
        areas={house.areas}
      />
    </SettingsDetailShell>
  );
}
