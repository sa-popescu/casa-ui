// The add-ons installed next to Home Assistant: which run, which have an
// update, and the way to each one's page and to the store.

import { Store } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_ADDONS_TYPE, parseHaAddons, type HaAddonRow } from '../../../services/haAddonsProtocol';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminStatusNotice, HaListHeader } from './HaAdminParts';
import { HaAddonIcon, addonStateKey, addonTone } from './HaAddonParts';
import { haAddonRoute, haSettingsPageRoute } from './haSettingsRoutes';
import { useHaAdminResource } from './useHaAdmin';

const ADDONS_MESSAGE = { type: HA_ADDONS_TYPE };

/** Updates first, then by name. */
export function sortAddons(addons: HaAddonRow[]) {
  return [...addons].sort(
    (left, right) => Number(right.updateAvailable) - Number(left.updateAvailable) || left.name.localeCompare(right.name),
  );
}

export function HaAddonsPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, ADDONS_MESSAGE, parseHaAddons);

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;
  if (!state.value.available) {
    return <p className="dashboard-content-surface rounded-xl px-4 py-4 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.addons.unavailable')}</p>;
  }

  const addons = sortAddons(state.value.addons);
  const updates = addons.filter((addon) => addon.updateAvailable).length;

  return (
    <div className="space-y-5">
      <div>
        <HaListHeader
          text={
            addons.length === 0
              ? t('haSettings.addons.none')
              : updates > 0
                ? t('haSettings.addons.summaryUpdates', { count: addons.length, updates })
                : t('haSettings.addons.summary', { count: addons.length })
          }
          busy={state.refreshing}
          onRefresh={() => void refresh()}
        />
        {addons.length > 0 ? (
          <SettingsList>
            {addons.map((addon) => (
              <SettingsListRow
                key={addon.slug}
                leading={<HaAddonIcon slug={addon.slug} hasIcon={addon.hasIcon} size={32} />}
                title={addon.name}
                subtitle={addon.updateAvailable && addon.versionLatest
                  ? t('haSettings.addons.updateTo', { version: addon.versionLatest })
                  : addon.version ?? undefined}
                value={t(addonStateKey(addon.state))}
                tone={addon.updateAvailable ? 'warn' : addonTone(addon.state)}
                onClick={() => onNavigate(haAddonRoute(addon.slug))}
              />
            ))}
          </SettingsList>
        ) : null}
      </div>
      <SettingsList>
        <SettingsListRow icon={Store} title={t('haSettings.addonStore.title')} onClick={() => onNavigate(haSettingsPageRoute('addon-store'))} />
      </SettingsList>
    </div>
  );
}
