// Adding an integration or a device: what Home Assistant found on its own
// first, then every integration that sets up from the interface, by name.
// Choosing one walks through its setup here (HaFlowPanel).

import { useMemo, useState } from 'react';
import { Radar, Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_FLOW_HANDLERS_TYPE,
  HA_FLOW_IGNORE_TYPE,
  HA_FLOW_PROGRESS_TYPE,
  parseHaFlowHandlers,
  parseHaFlowProgress,
  type HaFlowHandler,
} from '../../../services/haSetupProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HaFlowPanel, type HaFlowStart } from './HaFlowPanel';
import { haSettingsPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const HANDLERS_MESSAGE = { type: HA_FLOW_HANDLERS_TYPE };
const LIST_LIMIT = 60;

/** The integrations whose name or domain holds every word typed; helpers after. */
export function matchHandlers(handlers: readonly HaFlowHandler[], query: string): HaFlowHandler[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? handlers.filter((handler) => {
        const haystack = `${handler.name} ${handler.domain}`.toLocaleLowerCase();
        return words.every((word) => haystack.includes(word));
      })
    : handlers;
  return [...found].sort((left, right) => Number(left.helper) - Number(right.helper) || left.name.localeCompare(right.name));
}

export function HaAddIntegrationPage({
  house,
  onNavigate,
  initialQuery = '',
}: {
  house: SettingsHouse;
  onNavigate: SettingsNavigate;
  /** What the Settings search was looking for, already typed. */
  initialQuery?: string;
}) {
  const { t, locale } = useI18n();
  const handlers = useHaAdminResource(house, HANDLERS_MESSAGE, parseHaFlowHandlers);
  const progressMessage = useMemo(() => ({ type: HA_FLOW_PROGRESS_TYPE, language: locale }), [locale]);
  const found = useHaAdminResource(house, progressMessage, parseHaFlowProgress);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [query, setQuery] = useState(initialQuery);
  const [running, setRunning] = useState<(HaFlowStart & { key: string }) | null>(null);

  const matches = useMemo(() => (handlers.state.status === 'ready' ? matchHandlers(handlers.state.value, query) : []), [handlers.state, query]);

  if (running) {
    return (
      <HaFlowPanel
        key={running.key}
        house={house}
        start={running}
        onNavigate={onNavigate}
        onEnded={(added) => {
          setRunning(null);
          if (added) onNavigate(haSettingsPageRoute('integrations'));
          else void found.refresh();
        }}
      />
    );
  }

  const flows = found.state.status === 'ready' ? found.state.value : [];
  return (
    <div className="space-y-3">
      <HaAdminFeedbackLine feedback={action.feedback} />
      {flows.length > 0 ? (
        <section className="space-y-2">
          <p className="flex items-center gap-2 px-1 text-sm font-medium">
            <Radar size={16} aria-hidden="true" />
            {t('haSettings.addIntegration.found', { count: flows.length })}
          </p>
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {flows.map((flow) => (
              <li key={flow.flowId} className="flex min-h-14 min-w-0 items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{flow.title}</span>
                  {flow.title !== flow.name ? <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">{flow.name}</span> : null}
                </span>
                <HaSmallButton onClick={() => setRunning({ flowId: flow.flowId, key: flow.flowId })}>{t('haSettings.addIntegration.configure')}</HaSmallButton>
                {flow.canIgnore ? (
                  <HaSmallButton
                    busy={action.busyKey === `ignore:${flow.flowId}`}
                    onClick={() =>
                      void action
                        .run(`ignore:${flow.flowId}`, { type: HA_FLOW_IGNORE_TYPE, flow_id: flow.flowId }, t('haSettings.addIntegration.ignored', { name: flow.title }))
                        .then((answer) => (answer !== undefined ? found.refresh() : undefined))
                    }
                  >
                    {t('haSettings.addIntegration.ignore')}
                  </HaSmallButton>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {handlers.state.status !== 'ready' ? (
        <HaAdminStatusNotice status={handlers.state.status} />
      ) : (
        <>
          <HaListHeader
            text={t('haSettings.addIntegration.summary', { count: handlers.state.value.length })}
            busy={handlers.state.refreshing || (found.state.status === 'ready' && found.state.refreshing)}
            onRefresh={() => {
              void handlers.refresh();
              void found.refresh();
            }}
          />
          <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
            <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
            <span className="sr-only">{t('haSettings.addIntegration.search')}</span>
            <input
              type="search"
              value={query}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('haSettings.addIntegration.search')}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
            />
          </label>
          {matches.length === 0 ? (
            <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.addIntegration.none')}</p>
          ) : (
            <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
              {matches.slice(0, LIST_LIMIT).map((handler) => (
                <li key={handler.domain}>
                  <button
                    type="button"
                    onClick={() => setRunning({ handler: handler.handler, key: `${handler.domain}:${Date.now()}` })}
                    className="flex min-h-12 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{handler.name}</span>
                    {handler.helper ? <span className="shrink-0 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addIntegration.helper')}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {matches.length > LIST_LIMIT ? (
            <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addIntegration.more', { count: matches.length - LIST_LIMIT })}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
