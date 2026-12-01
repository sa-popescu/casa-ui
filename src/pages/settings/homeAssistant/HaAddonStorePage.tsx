// Every add-on the store offers, from every repository Home Assistant knows:
// search them and install one, which then appears with the installed add-ons.

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_STORE_INSTALL_TYPE, HA_STORE_TYPE, parseHaStore, type HaStoreAddon } from '../../../services/haAddonsProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HaAddonIcon } from './HaAddonParts';
import { haAddonRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const STORE_MESSAGE = { type: HA_STORE_TYPE };
// Without a search, the first ones only: the store lists hundreds.
const FIRST_SHOWN = 60;

export function filterStore(addons: HaStoreAddon[], query: string, repositoryNames: Map<string, string>) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return addons;
  return addons.filter((addon) =>
    `${addon.name} ${addon.description} ${addon.slug} ${repositoryNames.get(addon.repository ?? '') ?? ''}`
      .toLocaleLowerCase()
      .includes(needle),
  );
}

export function HaAddonStorePage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, STORE_MESSAGE, parseHaStore);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [query, setQuery] = useState('');
  const [installing, setInstalling] = useState<Set<string>>(() => new Set());

  const repositoryNames = useMemo(
    () => new Map(state.status === 'ready' ? state.value.repositories.map((repo) => [repo.slug, repo.name]) : []),
    [state],
  );
  const matches = useMemo(
    () => (state.status === 'ready' ? filterStore(state.value.addons, query, repositoryNames) : []),
    [query, repositoryNames, state],
  );

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;
  if (!state.value.available) {
    return <p className="dashboard-content-surface rounded-xl px-4 py-4 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.addons.unavailable')}</p>;
  }

  const shown = query.trim() ? matches : matches.slice(0, FIRST_SHOWN);

  const install = async (addon: HaStoreAddon) => {
    const answer = await action.run(addon.slug, { type: HA_STORE_INSTALL_TYPE, slug: addon.slug }, t('haSettings.addonStore.installing', { name: addon.name }));
    if (answer !== undefined) setInstalling((current) => new Set(current).add(addon.slug));
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={t('haSettings.addonStore.summary', { count: state.value.addons.length, repositories: state.value.repositories.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
        <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
        <span className="sr-only">{t('haSettings.addonStore.search')}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('haSettings.addonStore.search')}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
        />
      </label>
      <HaAdminFeedbackLine feedback={action.feedback} />
      {shown.length === 0 ? (
        <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.addonStore.none')}</p>
      ) : (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {shown.map((addon) => {
            const repository = repositoryNames.get(addon.repository ?? '');
            return (
              <li key={addon.slug} className="flex min-w-0 items-start gap-3 px-4 py-3">
                <HaAddonIcon slug={addon.slug} hasIcon={addon.hasIcon} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{addon.name}</p>
                  {addon.description ? <p className="mt-0.5 line-clamp-2 text-xs text-[color:var(--ui-text-secondary)]">{addon.description}</p> : null}
                  {repository ? <p className="mt-0.5 truncate text-[11px] text-[color:var(--ui-text-tertiary)]">{repository}</p> : null}
                </div>
                {addon.installed ? (
                  <HaSmallButton onClick={() => onNavigate(haAddonRoute(addon.slug))}>{t('haSettings.addonStore.installed')}</HaSmallButton>
                ) : installing.has(addon.slug) ? (
                  <span className="shrink-0 pt-2 text-xs text-[color:var(--ui-text-secondary)]">{t('haSettings.addonStore.started')}</span>
                ) : addon.installable ? (
                  <HaSmallButton busy={action.busyKey === addon.slug} disabled={action.busyKey !== null} onClick={() => void install(addon)}>
                    {t('haSettings.addonStore.install')}
                  </HaSmallButton>
                ) : (
                  <span className="shrink-0 pt-2 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addonStore.notHere')}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!query.trim() && matches.length > shown.length ? (
        <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addonStore.more', { count: matches.length - shown.length })}</p>
      ) : null}
    </div>
  );
}
