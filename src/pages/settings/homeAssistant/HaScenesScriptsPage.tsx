// The scenes or the scripts of the house: run one, or open Home Assistant's
// editor for it inside Casa UI. Read from the house's live states.

import { useMemo, useState } from 'react';
import { Pencil, Play, Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { haEditorRoute } from './haSettingsRoutes';
import { useHaAdminAction } from './useHaAdmin';

export type HaRunnable = { entityId: string; name: string; editId: string | null; lastRun: string | null; running: boolean };

/** Every scene or script, by name; the id its editor opens with, when Home Assistant can edit it. */
export function runnablesOf(states: HaEntityStateMap, domain: 'scene' | 'script'): HaRunnable[] {
  return Object.entries(states)
    .filter(([entityId]) => entityId.startsWith(`${domain}.`))
    .map(([entityId, entity]) => {
      const attributes = entity.rawAttributes ?? {};
      const objectId = entityId.slice(domain.length + 1);
      const id = typeof attributes.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(attributes.id) ? attributes.id : null;
      return {
        entityId,
        name: typeof attributes.friendly_name === 'string' && attributes.friendly_name ? attributes.friendly_name : objectId,
        // A scene opens by its id; a script by its key, which only an editable one has an id for.
        editId: domain === 'scene' ? id : id ? objectId : null,
        lastRun: domain === 'scene' ? (entity.state && entity.state !== 'unknown' ? entity.state : null) : typeof attributes.last_triggered === 'string' ? attributes.last_triggered : null,
        running: domain === 'script' && entity.state === 'on',
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function HaScenesScriptsPage({ house, domain, onNavigate }: { house: SettingsHouse; domain: 'scene' | 'script'; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const dateTime = useHaDateTime();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [query, setQuery] = useState('');
  const all = useMemo(() => runnablesOf(house.states, domain), [domain, house.states]);
  const needle = query.trim().toLocaleLowerCase();
  const items = needle ? all.filter((item) => `${item.name} ${item.entityId}`.toLocaleLowerCase().includes(needle)) : all;

  const run = (item: HaRunnable) =>
    void action.run(
      `run:${item.entityId}`,
      { type: 'call_service', domain, service: 'turn_on', service_data: { entity_id: item.entityId } },
      t(domain === 'scene' ? 'haSettings.scenes.ran' : 'haSettings.scripts.ran', { name: item.name }),
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onNavigate(haEditorRoute(domain, null))}
          className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
        >
          <Pencil size={16} aria-hidden="true" />
          {t(domain === 'scene' ? 'haSettings.scenes.add' : 'haSettings.scripts.add')}
        </button>
      </div>
      <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">
        {all.length === 0
          ? t(domain === 'scene' ? 'haSettings.scenes.none' : 'haSettings.scripts.none')
          : t(domain === 'scene' ? 'haSettings.scenes.summary' : 'haSettings.scripts.summary', { count: all.length })}
      </p>
      {all.length > 8 ? (
        <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
          <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
          <span className="sr-only">{t('haSettings.scenes.search')}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('haSettings.scenes.search')}
            className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
          />
        </label>
      ) : null}
      <HaAdminFeedbackLine feedback={action.feedback} />
      {items.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {items.map((item) => (
            <li key={item.entityId} className="flex min-h-14 min-w-0 items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.name}</span>
                <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                  {item.running
                    ? t('haSettings.scripts.running')
                    : item.lastRun
                      ? t('haSettings.scenes.lastRun', { date: dateTime(item.lastRun) })
                      : t('haSettings.scenes.neverRun')}
                  {item.editId ? '' : ` · ${t('haSettings.scenes.inYaml')}`}
                </span>
              </span>
              {item.editId ? (
                <HaSmallButton onClick={() => onNavigate(haEditorRoute(domain, item.editId))}>
                  <Pencil size={12} aria-hidden="true" />
                  {t('haSettings.scenes.edit')}
                </HaSmallButton>
              ) : null}
              <HaSmallButton busy={action.busyKey === `run:${item.entityId}`} disabled={action.busyKey !== null} onClick={() => run(item)}>
                <Play size={12} aria-hidden="true" />
                {t(domain === 'scene' ? 'haSettings.scenes.run' : 'haSettings.scripts.run')}
              </HaSmallButton>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
