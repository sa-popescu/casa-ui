// The errors and warnings Home Assistant kept since it started (its
// system_log), newest first: who logged it, how many times, the message and,
// opened, the traceback. Copy one for a question; Clear empties the list;
// "Fix with AI" hands them all to the supervisor's AI and opens its page,
// where its answer comes in.

import { useState } from 'react';
import { Bot, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import { copyText } from '../../../components/settings/clientLogModel';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_ADMIN_LOG_CLEAR_TYPE, HA_ADMIN_LOG_TYPE, parseHaLog, type HaLogEntry } from '../../../services/haAdminProtocol';
import { HA_ADMIN_SUPERVISOR_ASK_TYPE } from '../../../services/supervisorProtocol';
import { STATUS_DOT } from '../statusTone';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { openHaEmbeddedPage } from './haEmbeddedOpen';
import { haSettingsPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const LOG_MESSAGE = { type: HA_ADMIN_LOG_TYPE };

export function formatHaLogEntry(entry: HaLogEntry) {
  const lines = [
    `${entry.timestamp ?? ''} ${entry.level} (${entry.name})${entry.count > 1 ? ` x${entry.count}` : ''}`.trim(),
    entry.source ? `Source: ${entry.source}` : '',
    entry.message,
    entry.exception ?? '',
  ];
  return lines.filter(Boolean).join('\n');
}

function entryKey(entry: HaLogEntry, index: number) {
  return `${entry.name}|${entry.source ?? ''}|${entry.firstOccurred ?? ''}|${index}`;
}

export function HaLogPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, LOG_MESSAGE, parseHaLog);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const dateTime = useHaDateTime();

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const entries = onlyErrors
    ? state.value.entries.filter((entry) => entry.level === 'ERROR' || entry.level === 'CRITICAL')
    : state.value.entries;
  const errors = state.value.entries.filter((entry) => entry.level === 'ERROR' || entry.level === 'CRITICAL').length;

  const clear = async () => {
    const answer = await action.run('clear', { type: HA_ADMIN_LOG_CLEAR_TYPE }, t('haSettings.log.cleared'));
    if (answer !== undefined) await refresh();
  };

  const fixWithAi = async () => {
    const message = t('haSettings.supervisor.chat.fixMessage');
    const answer = await action.run('ai', { type: HA_ADMIN_SUPERVISOR_ASK_TYPE, message, mode: 'fix' }, null);
    if (answer !== undefined) onNavigate(haSettingsPageRoute('supervisor'));
  };

  const copy = async (entry: HaLogEntry) => {
    const copied = await copyText(formatHaLogEntry(entry));
    action.setFeedback({ tone: copied ? 'ok' : 'danger', text: t(copied ? 'haSettings.log.copied' : 'haSettings.log.copyFailed') });
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={
          !state.value.available
            ? t('haSettings.log.unavailable')
            : state.value.entries.length === 0
              ? t('haSettings.log.none')
              : t('haSettings.log.summary', { count: state.value.entries.length, errors })
        }
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      >
        {state.value.entries.length > 0 ? (
          <HaSmallButton busy={action.busyKey === 'clear'} onClick={() => void clear()}>
            {t('haSettings.log.clear')}
          </HaSmallButton>
        ) : null}
      </HaListHeader>
      <div className="flex flex-wrap gap-2">
        {state.value.entries.length > 0 ? (
          <HaSmallButton busy={action.busyKey === 'ai'} disabled={action.busyKey !== null} onClick={() => void fixWithAi()}>
            <Bot size={12} aria-hidden="true" />
            {t('haSettings.log.fixWithAi')}
          </HaSmallButton>
        ) : null}
        {errors > 0 && errors < state.value.entries.length ? (
          <HaSmallButton onClick={() => setOnlyErrors((value) => !value)}>
            {onlyErrors ? t('haSettings.log.showAll') : t('haSettings.log.onlyErrors')}
          </HaSmallButton>
        ) : null}
        <HaSmallButton onClick={() => openHaEmbeddedPage('full-log', onNavigate)}>{t('haSettings.log.full')}</HaSmallButton>
      </div>
      <HaAdminFeedbackLine feedback={action.feedback} />
      {entries.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {entries.map((entry, index) => {
            const key = entryKey(entry, index);
            const open = openKey === key;
            const tone = entry.level === 'WARNING' ? 'warn' : 'danger';
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenKey(open ? null : key)}
                  className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                >
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[tone]}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${open ? 'whitespace-pre-wrap break-words' : 'line-clamp-2 break-words'}`}>
                      {entry.message}
                    </span>
                    <span className="mt-1 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                      {[entry.name, dateTime(entry.timestamp), entry.count > 1 ? t('haSettings.log.times', { count: entry.count }) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {open ? (
                    <ChevronUp size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-tertiary)]" />
                  ) : (
                    <ChevronDown size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-tertiary)]" />
                  )}
                </button>
                {open ? (
                  <div className="space-y-2 px-4 pb-4 pl-[2.375rem]">
                    {entry.source ? (
                      <p className="break-all text-xs text-[color:var(--ui-text-secondary)]">{entry.source}</p>
                    ) : null}
                    {entry.exception ? (
                      <pre className="max-h-72 overflow-auto rounded-lg bg-[color:var(--ui-fill-tertiary)] p-3 text-[11px] leading-5">
                        {entry.exception}
                      </pre>
                    ) : null}
                    <HaSmallButton onClick={() => void copy(entry)}>
                      <Copy size={12} aria-hidden="true" />
                      {t('haSettings.log.copy')}
                    </HaSmallButton>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
