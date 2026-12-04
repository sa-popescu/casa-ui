// The Settings hub at /settings, phone settings style: the search first, then
// the person, what in the house wants attention, and a handful of categories,
// each one row naming what it holds. A category opens its own page
// (/settings/section/<id>) listing Casa UI's and Home Assistant's settings
// side by side. While something is typed, the search's results replace the
// hub.

import { useId, useState } from 'react';
import type { DeviceHealthSnapshot } from '../../../components/settings/deviceHealthModel';
import type { ProfileHouseMember } from '../../../components/settings/settingsHouseAccessModel';
import { SettingsDeviceAreaAssistant } from '../../../components/settings/SettingsDeviceAreaAssistant';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { HA_ADMIN_SUMMARY_TYPE, parseHaAdminSummary } from '../../../services/haAdminProtocol';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { resolveHaShellAccess } from '../../../services/haShellPreferences';
import type { DashboardAppearanceMode } from '../../../theme/dashboardTheme';
import type { DeviceAreaAssistant } from '../devices/useDeviceAreaAssistant';
import { HA_PAGE_TITLES } from '../homeAssistant/haHubRowsModel';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import { SettingsSearchField, SettingsSearchResults, useSettingsSearch } from '../search/SettingsSearch';
import type { SettingsSearchEntry } from '../search/settingsSearchModel';
import { buildSettingsCategories, settingsCategoryRoute, type SettingsCategoryId, type SettingsItem } from '../settingsCategories';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate, SettingsProfile } from '../settingsPageTypes';
import type { SystemStatus } from '../system/useSystemStatus';
import { CasaUiUpdateCard } from '../system/CasaUiUpdateCard';
import type { CasaUiUpdateState } from '../system/useCasaUiUpdate';
import { usePluralLabel } from '../usePluralLabel';
import { describeHubRow, type HubRowView } from './hubRowsModel';
import { SettingsHubRow, openHubRowTarget, type HubRowActions } from './SettingsHubRow';
import { CATEGORY_TITLE_KEYS, describeCategory, describeSettingsItem, settingsItemKey, type CategoryView, type SettingsItemText } from './settingsItemsModel';
import { useHubRowContext } from './useHubRowContext';

const SUMMARY_MESSAGE = { type: HA_ADMIN_SUMMARY_TYPE };

// Other words an entry answers to in the search, beyond its title (and, for
// Home Assistant's pages, their subtitle).
const ROW_KEYWORDS: Partial<Record<string, TranslationKey>> = {
  'hub:health': 'settings.search.kw.health',
  'hub:rooms': 'settings.search.kw.rooms',
  'hub:deviceAreas': 'settings.search.kw.deviceAreas',
  'hub:people': 'settings.search.kw.people',
  'hub:modes': 'settings.search.kw.modes',
  'hub:attention': 'settings.search.kw.attention',
  'hub:security': 'settings.search.kw.security',
  'hub:profile': 'settings.search.kw.profile',
  'hub:appearance': 'settings.search.kw.appearance',
  'hub:language': 'settings.search.kw.language',
  'hub:thisDevice': 'settings.search.kw.thisDevice',
  'hub:panel': 'settings.search.kw.panel',
  'hub:connection': 'settings.search.kw.connection',
  'hub:devices': 'settings.search.kw.devices',
  'hub:entities': 'settings.search.kw.entities',
  'hub:applianceTypes': 'settings.search.kw.applianceTypes',
  'hub:notifications': 'settings.search.kw.notifications',
  'hub:services': 'settings.search.kw.services',
  'hub:system': 'settings.search.kw.system',
  'hub:updates': 'settings.search.kw.updates',
  'hub:data': 'settings.search.kw.data',
  'hub:advanced': 'settings.search.kw.advanced',
  'link:automationsPage': 'settings.search.kw.automations',
  'embed:all': 'settings.search.kw.allHa',
  'ha:network': 'settings.search.kw.network',
  'ha:backups': 'settings.search.kw.haBackups',
  'ha:log': 'settings.search.kw.haLog',
  'ha:supervisor': 'settings.search.kw.supervisor',
  'ha:energy': 'settings.search.kw.energy',
  'ha:voice': 'settings.search.kw.voice',
  'ha:users': 'settings.search.kw.users',
  'ha:general': 'settings.search.kw.general',
  'ha:integrations': 'settings.search.kw.integrations',
  'ha:addons': 'settings.search.kw.addons',
  'ha:helpers': 'settings.search.kw.helpers',
  'ha:developer-tools': 'settings.search.kw.devTools',
  'ha:zones': 'settings.search.kw.zones',
  'ha:repairs': 'settings.search.kw.repairs',
  'ha:scenes': 'settings.search.kw.scenes',
  'ha:scripts': 'settings.search.kw.scripts',
};

export function SettingsHubPage({
  house,
  houseMembers,
  profile,
  developerMode,
  appearanceMode,
  canChangeAppearance,
  deviceHealthSnapshots,
  systemStatus,
  areaAssistant,
  casaUiUpdate,
  category = null,
  onNavigate,
  onOpenUpdates,
}: {
  house: SettingsHouse;
  houseMembers: ProfileHouseMember[];
  profile?: SettingsProfile;
  developerMode: boolean;
  appearanceMode?: DashboardAppearanceMode;
  canChangeAppearance: boolean;
  deviceHealthSnapshots: DeviceHealthSnapshot[];
  systemStatus: SystemStatus;
  areaAssistant: DeviceAreaAssistant;
  /** Casa UI's own update; absent in tests that do not need it. */
  casaUiUpdate?: CasaUiUpdateState;
  /** The category this page shows (/settings/section/<id>); null for the hub itself. */
  category?: SettingsCategoryId | null;
  onNavigate: SettingsNavigate;
  onOpenUpdates: () => void;
}) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const pluralLabel = usePluralLabel();
  const security = useDashboardSecurity();
  const admin = security.can('manage_system_maintenance');
  const rowContext = useHubRowContext({
    house,
    houseMembers,
    profile,
    appearanceMode,
    developerMode,
    deviceHealthSnapshots,
    deviceAreaCandidateCount: areaAssistant.candidateCount,
    systemVitals: systemStatus.vitals,
    availableUpdateCount: systemStatus.availableUpdates.length,
  });
  // Home Assistant's counts (integrations that do not work, repairs, errors): administrators only.
  const { state: summaryState } = useHaAdminResource(house, SUMMARY_MESSAGE, parseHaAdminSummary, admin);
  const summary = summaryState.status === 'ready' ? summaryState.value : null;
  const canManageData =
    security.can('download_backup') || security.can('restore_backup') || security.can('reset_dashboard');
  const access = {
    manageRooms: security.can('manage_rooms'),
    manageSecurity: security.can('manage_security_config'),
    maintainSystem: admin,
    manageData: canManageData,
    developerMode: security.can('developer_mode'),
    hasProfile: Boolean(profile),
    canChangeAppearance,
    panelAvailable: resolveHaShellAccess().available,
    hasUpdates: systemStatus.updateEntities.length > 0,
    unassignedDeviceCount: areaAssistant.candidateCount,
    houseModes: Boolean(house.callApi),
    haAdmin: admin,
    addonsAvailable: Boolean(summary?.addonsAvailable),
  };
  const formatDay = (value: string) => {
    const time = Date.parse(value);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'short' }) : value;
  };
  const text: SettingsItemText = { t, locale, formatNumber, pluralLabel, formatDay };
  const categories = buildSettingsCategories(access).map((entry) => describeCategory(entry, rowContext, summary, text, t));
  const rowActions: HubRowActions = {
    onNavigate,
    onOpenAreaAssistant: areaAssistant.open,
    onOpenUpdates,
    onOpenProfile: profile?.onOpen,
    embedPaths: { addons: summary?.addonsPath },
  };

  // What wants attention now, above the categories: the house's health always,
  // the rest only while there is something to do.
  const attention: Array<{ key: string; view: HubRowView }> = [];
  const health = describeHubRow('health', rowContext, text);
  if (health) attention.push({ key: 'hub:health', view: health });
  const attentionItems: SettingsItem[] = [];
  if (access.manageRooms && access.unassignedDeviceCount > 0) attentionItems.push({ kind: 'hub', row: 'deviceAreas' });
  if (admin && rowContext.availableUpdateCount > 0) attentionItems.push({ kind: 'hub', row: 'updates' });
  if (admin && summary && summary.integrationsFailed > 0) attentionItems.push({ kind: 'ha', page: 'integrations' });
  if (admin && summary && summary.repairs > 0) attentionItems.push({ kind: 'ha', page: 'repairs' });
  for (const item of attentionItems) {
    const view = describeSettingsItem(item, rowContext, summary, text);
    if (view) attention.push({ key: settingsItemKey(item), view });
  }

  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);
  const profileView = profile ? describeHubRow('profile', rowContext, text) : null;
  // A few dozen entries, rebuilt with the rows they come from.
  const staticEntries = buildStaticEntries(categories, attention, profileView, t);
  const search = useSettingsSearch({
    query,
    staticEntries,
    house,
    admin,
    addonsAvailable: access.addonsAvailable,
    live: searched,
  });
  const resultsId = useId();
  const onQueryChange = (value: string) => {
    setQuery(value);
    if (value.trim()) setSearched(true);
  };
  const openFirstResult = () => {
    const first = search.results[0]?.entries[0];
    if (first) openHubRowTarget(first.target, rowActions);
  };

  if (category) {
    const view = categories.find((entry) => entry.id === category);
    return (
      <SettingsDetailShell
        title={t(CATEGORY_TITLE_KEYS[category])}
        subtitle={view?.subtitle ?? ''}
        onBack={() => onNavigate('/settings')}
      >
        {view ? (
          <SettingsList>
            {view.items.map(({ item, view: itemView }) => (
              <SettingsHubRow key={settingsItemKey(item)} view={itemView} actions={rowActions} />
            ))}
          </SettingsList>
        ) : (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.category.empty')}</p>
        )}
        <SettingsDeviceAreaAssistant {...areaAssistant.dialogProps} />
      </SettingsDetailShell>
    );
  }

  return (
    <div className="dashboard-page-scroll text-[color:var(--ui-text-primary)]">
      <header className="dashboard-page-content-wide">
        <h1 className="dashboard-page-title">{t('settings.hub.title')}</h1>
      </header>
      <div className="dashboard-page-content-wide mt-4 lg:max-w-3xl">
        <SettingsSearchField query={query} onQueryChange={onQueryChange} onSubmit={openFirstResult} resultsId={resultsId} />
      </div>
      {query.trim() ? (
        <main className="dashboard-page-content-wide mt-5 pb-10 lg:max-w-3xl">
          <SettingsSearchResults id={resultsId} query={query} results={search.results} loading={search.loadingLive} actions={rowActions} />
        </main>
      ) : (
        <>
          {casaUiUpdate ? (
            <CasaUiUpdateCard update={casaUiUpdate} isConnected={house.connected} className="dashboard-page-content-wide mt-5" />
          ) : null}
          {/* Phone: the person, what wants attention, then the categories.
              From the laptop width up, the categories on the left and the rest beside them. */}
          <main
            id={resultsId}
            className="dashboard-page-content-wide mt-5 grid grid-cols-[minmax(0,1fr)] gap-6 pb-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start"
          >
            <div className="space-y-6 lg:col-start-2 lg:row-start-1">
              {profileView ? (
                <SettingsList>
                  <SettingsHubRow view={profileView} actions={rowActions} />
                </SettingsList>
              ) : null}
              <SettingsList title={t('settings.hub.group.now')}>
                {attention.map(({ key, view }) => (
                  <SettingsHubRow key={key} view={view} actions={rowActions} />
                ))}
              </SettingsList>
            </div>
            <div className="lg:col-start-1 lg:row-start-1">
              <SettingsList title={t('settings.hub.group.all')}>
                {categories.map((entry) => (
                  <SettingsListRow
                    key={entry.id}
                    icon={entry.icon}
                    title={entry.title}
                    subtitle={entry.subtitle}
                    value={entry.value}
                    tone={entry.tone}
                    compactValue
                    onClick={() => onNavigate(settingsCategoryRoute(entry.id))}
                  />
                ))}
              </SettingsList>
            </div>
          </main>
        </>
      )}
      <SettingsDeviceAreaAssistant {...areaAssistant.dialogProps} />
    </div>
  );
}

/** Settings' own pages as the search finds them: the categories, and every entry with the category it is in. */
function buildStaticEntries(
  categories: CategoryView[],
  attention: Array<{ key: string; view: HubRowView }>,
  profileView: HubRowView | null,
  t: (key: TranslationKey) => string,
): SettingsSearchEntry[] {
  const entries: SettingsSearchEntry[] = [];
  const seen = new Set<string>();
  const add = (key: string, view: HubRowView, context: string, keywords: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({
      id: key,
      group: 'settings',
      title: view.title,
      context,
      keywords: [view.subtitle, keywords].filter(Boolean).join(' '),
      icon: view.icon,
      value: view.value,
      tone: view.tone,
      target: view.target,
    });
  };
  if (profileView) add('hub:profile', profileView, t('settings.search.kind.profile'), t('settings.search.kw.profile'));
  for (const category of categories) {
    entries.push({
      id: `category:${category.id}`,
      group: 'settings',
      title: category.title,
      context: category.subtitle,
      keywords: category.items.map(({ view }) => view.title).join(' '),
      icon: category.icon,
      target: { kind: 'route', path: settingsCategoryRoute(category.id) },
    });
    for (const { item, view } of category.items) {
      const key = settingsItemKey(item);
      const keywordKey = ROW_KEYWORDS[key];
      const haSubtitle = item.kind === 'ha' ? t(HA_PAGE_TITLES[item.page].subtitle) : '';
      add(key, view, category.title, [keywordKey ? t(keywordKey) : '', haSubtitle].filter(Boolean).join(' '));
    }
  }
  // The house's health is only above the categories.
  for (const { key, view } of attention) {
    const keywordKey = ROW_KEYWORDS[key];
    add(key, view, t('settings.hub.group.now'), keywordKey ? t(keywordKey) : '');
  }
  return entries;
}
