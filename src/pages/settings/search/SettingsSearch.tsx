// The search at the top of Settings: the field, and in place of the hub
// while something is typed, what answers it, grouped. Settings' own pages
// come from the hub; an administrator also finds the integrations, add-ons,
// devices, scenes, scripts, automations and helpers, read from Home Assistant
// the first time something is typed.

import { useId, useMemo, useRef, type KeyboardEvent } from 'react';
import { Clapperboard, Package, Plus, Puzzle, Router, Search, ToggleLeft, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { HA_ADDONS_TYPE, parseHaAddons } from '../../../services/haAddonsProtocol';
import { HA_ADMIN_INTEGRATIONS_TYPE, parseHaIntegrations } from '../../../services/haAdminProtocol';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';
import { openHubRowTarget, type HubRowActions } from '../hub/SettingsHubRow';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import type { SettingsHouse } from '../settingsPageTypes';
import {
  addIntegrationRoute,
  addonSearchEntries,
  deviceSearchEntries,
  entitySearchEntries,
  integrationSearchEntries,
  searchSettings,
  type SettingsSearchEntry,
  type SettingsSearchGroup,
} from './settingsSearchModel';

const GROUP_TITLES: Record<SettingsSearchGroup, TranslationKey> = {
  settings: 'settings.search.group.settings',
  integrations: 'settings.search.group.integrations',
  addons: 'settings.search.group.addons',
  devices: 'settings.search.group.devices',
  automations: 'settings.search.group.automations',
  helpers: 'settings.search.group.helpers',
  actions: 'settings.search.group.actions',
};

const INTEGRATIONS_MESSAGE = { type: HA_ADMIN_INTEGRATIONS_TYPE };
const ADDONS_MESSAGE = { type: HA_ADDONS_TYPE };

export function SettingsSearchField({
  query,
  onQueryChange,
  onSubmit,
  resultsId,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  onSubmit: () => void;
  resultsId: string;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onSubmit();
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      onQueryChange('');
    }
  };
  return (
    <div role="search" className="relative">
      <Search
        size={18}
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-tertiary)]"
      />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('settings.search.placeholder')}
        aria-label={t('settings.search.label')}
        aria-controls={resultsId}
        autoComplete="off"
        enterKeyHint="search"
        // 16px so a phone does not zoom in on the field.
        className="dashboard-content-surface block min-h-12 w-full rounded-xl py-2.5 pl-10 pr-12 text-base text-[color:var(--ui-text-primary)] outline-none placeholder:text-[color:var(--ui-text-tertiary)] focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)] [&::-webkit-search-cancel-button]:hidden"
      />
      {query ? (
        <button
          type="button"
          onClick={() => {
            onQueryChange('');
            inputRef.current?.focus();
          }}
          aria-label={t('settings.search.clear')}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)]"
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** Everything the search can find for this reader, with the query's results. */
export function useSettingsSearch({
  query,
  staticEntries,
  house,
  admin,
  addonsAvailable,
  live,
}: {
  query: string;
  staticEntries: readonly SettingsSearchEntry[];
  house: SettingsHouse;
  /** An administrator: Home Assistant's things are searched too. */
  admin: boolean;
  addonsAvailable: boolean;
  /** Something has been typed at least once: read the integrations and add-ons. */
  live: boolean;
}) {
  const { t } = useI18n();
  const integrations = useHaAdminResource(house, INTEGRATIONS_MESSAGE, parseHaIntegrations, admin && live);
  const addons = useHaAdminResource(house, ADDONS_MESSAGE, parseHaAddons, admin && live && addonsAvailable);

  const entries = useMemo(() => {
    if (!admin) return staticEntries;
    const all: SettingsSearchEntry[] = [...staticEntries];
    if (integrations.state.status === 'ready') {
      all.push(
        ...integrationSearchEntries(integrations.state.value, t('settings.search.kind.integration'), Puzzle, {
          failed: t('settings.search.notWorking'),
          disabled: t('haSettings.integrations.state.disabled'),
        }),
      );
    }
    if (addons.state.status === 'ready') {
      all.push(...addonSearchEntries(addons.state.value.addons, t('settings.search.kind.addon'), Package));
    }
    all.push(...deviceSearchEntries(house.deviceRegistry, house.areas, t('settings.search.kind.device'), Router));
    all.push(
      ...entitySearchEntries(
        house.states,
        {
          scenes: t('haSettings.scenes.title'),
          scripts: t('haSettings.scripts.title'),
          automations: t('automations.title'),
          helpers: t('haSettings.helpers.title'),
        },
        { automations: Clapperboard, helpers: ToggleLeft },
      ),
    );
    return all;
  }, [addons.state, admin, house.areas, house.deviceRegistry, house.states, integrations.state, staticEntries, t]);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const found = searchSettings(entries, query);
    // Something that is not set up yet: the integrations that can be added, already searched.
    if (admin && query.trim().length >= 2) {
      found.push({
        group: 'actions',
        total: 1,
        entries: [
          {
            id: 'action:add-integration',
            group: 'actions',
            title: t('settings.search.addIntegration', { query: query.trim() }),
            icon: Plus,
            target: { kind: 'route', path: addIntegrationRoute(query) },
          },
        ],
      });
    }
    return found;
  }, [admin, entries, query, t]);

  const loadingLive =
    admin && live && (integrations.state.status === 'loading' || (addonsAvailable && addons.state.status === 'loading'));
  return { results, loadingLive };
}

export function SettingsSearchResults({
  id,
  query,
  results,
  loading,
  actions,
}: {
  id: string;
  query: string;
  results: ReturnType<typeof useSettingsSearch>['results'];
  loading: boolean;
  actions: HubRowActions;
}) {
  const { t } = useI18n();
  const statusId = useId();
  const found = results.filter((result) => result.group !== 'actions');
  const count = found.reduce((total, result) => total + result.total, 0);
  return (
    <div id={id} className="space-y-6" aria-describedby={statusId}>
      <p id={statusId} role="status" className="px-1 text-sm text-[color:var(--ui-text-secondary)]">
        {count === 0
          ? loading
            ? t('settings.search.searching')
            : t('settings.search.nothing', { query: query.trim() })
          : t('settings.search.count', { count })}
      </p>
      {results.map((result) => (
        <div key={result.group}>
          <SettingsList title={t(GROUP_TITLES[result.group])}>
            {result.entries.map((entry) => (
              <SettingsListRow
                key={entry.id}
                icon={entry.icon}
                title={entry.title}
                subtitle={entry.context}
                value={entry.value}
                tone={entry.value ? entry.tone : undefined}
                onClick={() => openHubRowTarget(entry.target, actions)}
              />
            ))}
          </SettingsList>
          {result.total > result.entries.length ? (
            <p className="mt-2 px-1 text-xs text-[color:var(--ui-text-tertiary)]">
              {t('settings.search.more', { count: result.total - result.entries.length })}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
