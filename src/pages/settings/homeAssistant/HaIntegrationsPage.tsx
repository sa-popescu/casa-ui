// Every integration Home Assistant has set up: which work, which did not
// start and why, with Reload, Disable or Enable and Delete on each.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  HA_ADMIN_INTEGRATIONS_TYPE,
  HA_ADMIN_INTEGRATION_ACTION_TYPE,
  parseHaIntegrations,
  type HaAdminIntegrationAction,
  type HaIntegrationEntry,
} from '../../../services/haAdminProtocol';
import { integrationTone } from '../search/settingsSearchModel';
import { STATUS_DOT, type StatusTone } from '../statusTone';

export { integrationTone };
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { haSettingsPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const STATE_KEYS: Record<string, TranslationKey> = {
  loaded: 'haSettings.integrations.state.loaded',
  setup_error: 'haSettings.integrations.state.setupError',
  setup_retry: 'haSettings.integrations.state.setupRetry',
  migration_error: 'haSettings.integrations.state.migrationError',
  failed_unload: 'haSettings.integrations.state.failedUnload',
  setup_in_progress: 'haSettings.integrations.state.starting',
  unload_in_progress: 'haSettings.integrations.state.starting',
  not_loaded: 'haSettings.integrations.state.notLoaded',
};

const TONE_ORDER: Record<StatusTone, number> = { danger: 0, warn: 1, ok: 2, neutral: 3 };

/** Problems first, then what works, then what is switched off; by name inside each. */
export function sortIntegrations(entries: HaIntegrationEntry[]) {
  return [...entries].sort(
    (left, right) =>
      TONE_ORDER[integrationTone(left)] - TONE_ORDER[integrationTone(right)] ||
      left.name.localeCompare(right.name) ||
      left.title.localeCompare(right.title),
  );
}

const INTEGRATIONS_MESSAGE = { type: HA_ADMIN_INTEGRATIONS_TYPE };

export function HaIntegrationsPage({
  house,
  onNavigate,
  focusEntryId = null,
}: {
  house: SettingsHouse;
  onNavigate: SettingsNavigate;
  /** The integration the search opened this page for: unfolded and scrolled to. */
  focusEntryId?: string | null;
}) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, INTEGRATIONS_MESSAGE, parseHaIntegrations);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(focusEntryId);
  const focusedRef = useRef(false);
  useEffect(() => {
    if (focusedRef.current || !focusEntryId || state.status !== 'ready') return;
    focusedRef.current = true;
    const row = document.getElementById(`ha-integration-${focusEntryId}`);
    row?.scrollIntoView?.({ block: 'center' });
    row?.querySelector('button')?.focus({ preventScroll: true });
  }, [focusEntryId, state.status]);
  const [confirmDelete, setConfirmDelete] = useState<HaIntegrationEntry | null>(null);

  const entries = useMemo(() => {
    if (state.status !== 'ready') return [];
    const needle = query.trim().toLocaleLowerCase();
    const filtered = needle
      ? state.value.filter((entry) =>
          `${entry.name} ${entry.title} ${entry.domain}`.toLocaleLowerCase().includes(needle),
        )
      : state.value;
    return sortIntegrations(filtered);
  }, [query, state]);

  const failedCount = state.status === 'ready' ? state.value.filter((entry) => ['danger', 'warn'].includes(integrationTone(entry))).length : 0;

  const act = async (entry: HaIntegrationEntry, verb: HaAdminIntegrationAction) => {
    const okKeys: Record<HaAdminIntegrationAction, TranslationKey> = {
      reload: 'haSettings.integrations.reloaded',
      enable: 'haSettings.integrations.enabled',
      disable: 'haSettings.integrations.disabled',
      delete: 'haSettings.integrations.deleted',
    };
    const answer = await action.run(
      `${entry.entryId}:${verb}`,
      { type: HA_ADMIN_INTEGRATION_ACTION_TYPE, entry_id: entry.entryId, action: verb },
      t(okKeys[verb], { name: entry.title || entry.name }),
    );
    if (answer !== undefined) await refresh();
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => onNavigate(haSettingsPageRoute('add-integration'))}
        className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
      >
        <Plus size={16} aria-hidden="true" />
        {t('haSettings.integrations.add')}
      </button>

      {state.status !== 'ready' ? (
        <HaAdminStatusNotice status={state.status} />
      ) : (
        <>
          <HaListHeader
            text={
              failedCount > 0
                ? t('haSettings.integrations.summaryFailed', { count: state.value.length, failed: failedCount })
                : t('haSettings.integrations.summary', { count: state.value.length })
            }
            busy={state.refreshing}
            onRefresh={() => void refresh()}
          />
          <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
            <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
            <span className="sr-only">{t('haSettings.integrations.search')}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('haSettings.integrations.search')}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
            />
          </label>
          <HaAdminFeedbackLine feedback={action.feedback} />
          {entries.length === 0 ? (
            <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.integrations.none')}</p>
          ) : (
            <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
              {entries.map((entry) => {
                const tone = integrationTone(entry);
                const open = openId === entry.entryId;
                const stateText = entry.disabledBy
                  ? t('haSettings.integrations.state.disabled')
                  : t(STATE_KEYS[entry.state] ?? 'haSettings.integrations.state.notLoaded');
                const busy = action.busyKey?.startsWith(`${entry.entryId}:`) ?? false;
                return (
                  <li key={entry.entryId} id={`ha-integration-${entry.entryId}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenId(open ? null : entry.entryId)}
                      className="flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                    >
                      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[tone]}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{entry.title || entry.name}</span>
                        <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                          {entry.title && entry.title !== entry.name ? `${entry.name} · ` : ''}
                          {stateText}
                        </span>
                      </span>
                      {open ? (
                        <ChevronUp size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                      ) : (
                        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-tertiary)]" />
                      )}
                    </button>
                    {open ? (
                      <div className="space-y-3 px-4 pb-4 pl-[2.375rem]">
                        {entry.reason ? (
                          <p className="text-sm text-[color:var(--ui-danger)]">{entry.reason}</p>
                        ) : null}
                        <p className="text-xs text-[color:var(--ui-text-secondary)]">
                          {t('haSettings.integrations.counts', { devices: entry.devices, entities: entry.entities })}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {!entry.disabledBy ? (
                            <HaSmallButton busy={action.busyKey === `${entry.entryId}:reload`} disabled={busy} onClick={() => void act(entry, 'reload')}>
                              {t('haSettings.integrations.reload')}
                            </HaSmallButton>
                          ) : (
                            <HaSmallButton busy={action.busyKey === `${entry.entryId}:enable`} disabled={busy} onClick={() => void act(entry, 'enable')}>
                              {t('haSettings.integrations.enable')}
                            </HaSmallButton>
                          )}
                          {!entry.isCasaUi && !entry.disabledBy ? (
                            <HaSmallButton busy={action.busyKey === `${entry.entryId}:disable`} disabled={busy} onClick={() => void act(entry, 'disable')}>
                              {t('haSettings.integrations.disable')}
                            </HaSmallButton>
                          ) : null}
                          {!entry.isCasaUi ? (
                            <HaSmallButton tone="danger" disabled={busy} onClick={() => setConfirmDelete(entry)}>
                              {t('haSettings.integrations.delete')}
                            </HaSmallButton>
                          ) : null}
                        </div>
                        {entry.isCasaUi ? (
                          <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.integrations.casaUiNote')}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <SettingsConfirmDialog
        isOpen={confirmDelete !== null}
        title={t('haSettings.integrations.deleteTitle', { name: confirmDelete?.title || confirmDelete?.name || '' })}
        description={t('haSettings.integrations.deleteDescription')}
        confirmLabel={t('haSettings.integrations.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const entry = confirmDelete;
          setConfirmDelete(null);
          if (entry) void act(entry, 'delete');
        }}
      />
    </div>
  );
}
