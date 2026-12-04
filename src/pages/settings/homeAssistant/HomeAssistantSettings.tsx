// Home Assistant's own settings inside Casa UI, for administrators: the
// integrations, the repairs, the bell, the log and the backups drawn here,
// and every other Home Assistant page opened inside Casa UI. Loaded only when
// one of its addresses opens.

import { useMemo } from 'react';
import { ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_ADMIN_SUMMARY_TYPE, parseHaAdminSummary } from '../../../services/haAdminProtocol';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { AccessDeniedNotice } from '../subpages/AccessDeniedNotice';
import { HaAdminStatusNotice } from './HaAdminParts';
import { HaAddIntegrationPage } from './HaAddIntegrationPage';
import { HaAddonPage } from './HaAddonPage';
import { HaAddonStorePage } from './HaAddonStorePage';
import { HaAddonWebUi } from './HaAddonWebUi';
import { HaAddonsPage } from './HaAddonsPage';
import { HaBackupsPage } from './HaBackupsPage';
import { HaBellPage } from './HaBellPage';
import { HaDevToolsPage } from './HaDevToolsPage';
import { HaEnergyPage } from './HaEnergyPage';
import { HaCollectionPage, type HaCollectionKind } from './HaCollectionPage';
import { HaGeneralPage } from './HaGeneralPage';
import { HaNetworkPage } from './HaNetworkPage';
import { HaPeoplePage } from './HaPeoplePage';
import { HaScenesScriptsPage } from './HaScenesScriptsPage';
import { HaUsersPage } from './HaUsersPage';
import { HaVoicePage } from './HaVoicePage';
import { HELPER_KIND_LABELS, collectionFields } from './haCollectionForms';
import { HA_HELPER_COLLECTIONS } from '../../../services/haCollectionsProtocol';
import { openHaEmbeddedPage } from './haEmbeddedOpen';
import { HaEmbeddedPageView } from './HaEmbeddedPage';
import { HaIntegrationsPage } from './HaIntegrationsPage';
import { HaLogPage } from './HaLogPage';
import { HaRepairsPage } from './HaRepairsPage';
import { HaSupervisorPage } from './HaSupervisorPage';
import {
  HA_EMBEDDED_PAGES,
  HA_SETTINGS_ROUTE,
  haSettingsPageRoute,
  resolveHaSettingsLocation,
  type HaEmbeddedPage,
} from './haSettingsRoutes';
import { useHaAdminResource } from './useHaAdmin';
import { routeQueryParam } from '../search/settingsSearchModel';
import { settingsCategoryOfPage } from '../settingsCategories';
import { CATEGORY_TITLE_KEYS } from '../hub/settingsItemsModel';
import { HA_HOUSE_ROWS, HA_PAGE_TITLES, HA_SYSTEM_ROWS, haHubRows } from './haHubRowsModel';

const SUMMARY_MESSAGE = { type: HA_ADMIN_SUMMARY_TYPE };

function HaSettingsHub({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t, formatDate } = useI18n();
  const { state } = useHaAdminResource(house, SUMMARY_MESSAGE, parseHaAdminSummary);
  const summary = state.status === 'ready' ? state.value : null;
  const formatDay = (value: string) => {
    const time = Date.parse(value);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'short' }) : value;
  };
  const rows = haHubRows(summary, t, formatDay);
  const embedded = HA_EMBEDDED_PAGES.filter(
    (page) => !page.unlisted && (!page.needsSupervisor || summary?.addonsAvailable),
  );

  return (
    <div className="space-y-6">
      {state.status !== 'ready' && state.status !== 'loading' ? <HaAdminStatusNotice status={state.status} /> : null}
      <SettingsList title={t('haSettings.hub.inCasaUi')}>
        {rows.map((row) => (
          <SettingsListRow
            key={row.page}
            icon={row.icon}
            title={t(HA_PAGE_TITLES[row.page].title)}
            value={row.value}
            tone={row.tone}
            onClick={() => onNavigate(haSettingsPageRoute(row.page))}
          />
        ))}
      </SettingsList>
      <SettingsList title={t('haSettings.hub.house')}>
        {HA_HOUSE_ROWS.map((row) => (
          <SettingsListRow
            key={row.page}
            icon={row.icon}
            title={t(HA_PAGE_TITLES[row.page].title)}
            onClick={() => onNavigate(haSettingsPageRoute(row.page))}
          />
        ))}
      </SettingsList>
      <SettingsList title={t('haSettings.hub.system')}>
        {HA_SYSTEM_ROWS.map((row) => (
          <SettingsListRow
            key={row.page}
            icon={row.icon}
            title={t(HA_PAGE_TITLES[row.page].title)}
            onClick={() => onNavigate(haSettingsPageRoute(row.page))}
          />
        ))}
      </SettingsList>
      <div>
        <SettingsList title={t('haSettings.hub.inHa')}>
          {embedded.map((page) => (
            <SettingsListRow
              key={page.key}
              icon={ExternalLink}
              title={t(page.titleKey)}
              onClick={() =>
                openHaEmbeddedPage(page.key, onNavigate, {
                  path: page.key === 'addons' ? summary?.addonsPath : undefined,
                })
              }
            />
          ))}
        </SettingsList>
        <p className="mt-2 px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('haSettings.hub.inHaHint')}</p>
      </div>
    </div>
  );
}

/**
 * The add-ons, at the address this Home Assistant has them: its own /hassio
 * panel before, Settings at /config/apps since they became apps.
 */
function HaAddonsPageView({
  house,
  page,
  onNavigate,
  backTo,
}: {
  house: SettingsHouse;
  page: HaEmbeddedPage;
  onNavigate: SettingsNavigate;
  backTo: string;
}) {
  const { state } = useHaAdminResource(house, SUMMARY_MESSAGE, parseHaAdminSummary);
  if (state.status === 'loading') {
    return <HaEmbeddedPageView page={page} onNavigate={onNavigate} backTo={backTo} pending />;
  }
  const path = state.status === 'ready' ? state.value.addonsPath : page.path;
  return <HaEmbeddedPageView page={{ ...page, path }} onNavigate={onNavigate} backTo={backTo} />;
}

function HaHelpersPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const kinds = useMemo<HaCollectionKind[]>(
    () => HA_HELPER_COLLECTIONS.map((collection) => ({ collection, label: HELPER_KIND_LABELS[collection], fields: collectionFields(collection, t) })),
    [t],
  );
  return (
    <HaCollectionPage
      house={house}
      kinds={kinds}
      summary={(count) => t('haSettings.helpers.summary', { count })}
      emptyText={t('haSettings.helpers.none')}
      addLabel={t('haSettings.helpers.add')}
      hint={t('haSettings.helpers.hint')}
    />
  );
}

function HaZonesPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const kinds = useMemo<HaCollectionKind[]>(
    () => [{ collection: 'zone', label: 'haSettings.zones.kind', fields: collectionFields('zone', t) }],
    [t],
  );
  return (
    <HaCollectionPage
      house={house}
      kinds={kinds}
      summary={(count) => t('haSettings.zones.summary', { count })}
      emptyText={t('haSettings.zones.none')}
      addLabel={t('haSettings.zones.add')}
      hint={t('haSettings.zones.hint')}
    />
  );
}

export default function HomeAssistantSettings({
  path,
  route,
  house,
  onNavigate,
}: {
  path: string;
  /** The whole address, with what the search asked for (?entry=, ?q=). */
  route?: string;
  house: SettingsHouse;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const location = useMemo(() => resolveHaSettingsLocation(path), [path]);
  const allowed = security.can('manage_system_maintenance');

  if (allowed && location?.kind === 'addon') {
    return location.open ? (
      <HaAddonWebUi slug={location.slug} house={house} onNavigate={onNavigate} />
    ) : (
      <HaAddonPage slug={location.slug} house={house} onNavigate={onNavigate} />
    );
  }

  if (allowed && location?.kind === 'embed') {
    // Steps a Casa UI page sent the reader to go back to that page.
    const backTo =
      location.page.key === 'repairs'
        ? haSettingsPageRoute('repairs')
        : location.page.key === 'backups'
          ? haSettingsPageRoute('backups')
          : location.page.key === 'full-log'
            ? haSettingsPageRoute('log')
            : location.page.key === 'add-integration'
              ? haSettingsPageRoute('add-integration')
              : location.page.key === 'scene-editor'
                ? haSettingsPageRoute('scenes')
                : location.page.key === 'script-editor'
                  ? haSettingsPageRoute('scripts')
                  : location.page.key === 'energy' || location.page.key === 'network' || location.page.key === 'voice' || location.page.key === 'developer-tools'
                    ? haSettingsPageRoute(location.page.key)
                    : HA_SETTINGS_ROUTE;
    if (location.page.key === 'addons') {
      return <HaAddonsPageView house={house} page={location.page} onNavigate={onNavigate} backTo={backTo} />;
    }
    return <HaEmbeddedPageView page={location.page} onNavigate={onNavigate} backTo={backTo} />;
  }

  const page = location?.kind === 'page' ? location.page : null;
  // Back from a page leads to the Settings category it is in (see settingsBackTarget).
  const category = settingsCategoryOfPage(path);
  return (
    <SettingsDetailShell
      title={page ? t(HA_PAGE_TITLES[page].title) : t('haSettings.title')}
      subtitle={page ? t(HA_PAGE_TITLES[page].subtitle) : t('haSettings.subtitle')}
      backLabel={
        page === 'addon-store'
          ? t('haSettings.addons.title')
          : page === 'add-integration'
            ? t('haSettings.integrations.title')
            : category
              ? t(CATEGORY_TITLE_KEYS[category])
              : page
                ? t('haSettings.title')
                : undefined
      }
      onBack={() =>
        onNavigate(
          page === 'addon-store'
            ? haSettingsPageRoute('addons')
            : page === 'add-integration'
              ? haSettingsPageRoute('integrations')
              : page
                ? HA_SETTINGS_ROUTE
                : '/settings',
        )
      }
    >
      {!allowed ? (
        <AccessDeniedNotice message={t('haSettings.adminOnly')} />
      ) : page === 'integrations' ? (
        <HaIntegrationsPage house={house} onNavigate={onNavigate} focusEntryId={routeQueryParam(route, 'entry')} />
      ) : page === 'repairs' ? (
        <HaRepairsPage house={house} onNavigate={onNavigate} />
      ) : page === 'notifications' ? (
        <HaBellPage house={house} />
      ) : page === 'log' ? (
        <HaLogPage house={house} onNavigate={onNavigate} />
      ) : page === 'backups' ? (
        <HaBackupsPage house={house} onNavigate={onNavigate} />
      ) : page === 'addons' ? (
        <HaAddonsPage house={house} onNavigate={onNavigate} />
      ) : page === 'addon-store' ? (
        <HaAddonStorePage house={house} onNavigate={onNavigate} />
      ) : page === 'scenes' || page === 'scripts' ? (
        <HaScenesScriptsPage key={page} house={house} domain={page === 'scenes' ? 'scene' : 'script'} onNavigate={onNavigate} />
      ) : page === 'helpers' ? (
        <HaHelpersPage house={house} />
      ) : page === 'zones' ? (
        <HaZonesPage house={house} />
      ) : page === 'people' ? (
        <HaPeoplePage house={house} />
      ) : page === 'general' ? (
        <HaGeneralPage house={house} />
      ) : page === 'add-integration' ? (
        <HaAddIntegrationPage house={house} onNavigate={onNavigate} initialQuery={routeQueryParam(route, 'q') ?? ''} />
      ) : page === 'users' ? (
        <HaUsersPage house={house} />
      ) : page === 'energy' ? (
        <HaEnergyPage house={house} onNavigate={onNavigate} />
      ) : page === 'network' ? (
        <HaNetworkPage house={house} />
      ) : page === 'voice' ? (
        <HaVoicePage house={house} onNavigate={onNavigate} />
      ) : page === 'developer-tools' ? (
        <HaDevToolsPage house={house} />
      ) : page === 'supervisor' ? (
        <HaSupervisorPage house={house} />
      ) : (
        <HaSettingsHub house={house} onNavigate={onNavigate} />
      )}
    </SettingsDetailShell>
  );
}
