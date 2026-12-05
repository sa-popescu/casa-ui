// Casa UI's supervisor (custom_components/casaui/supervisor.py): every few
// minutes it reloads the integrations that failed or went dark, reports new
// errors and repairs, asks the AI (an ai_task entity, Google Gemini) about
// what it could not fix, and pushes what it did. Here: on or off, the AI, a
// conversation with the AI (HaSupervisorChat), and the journal of everything
// it did, newest first.

import { useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronUp } from 'lucide-react';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  HA_ADMIN_SUPERVISOR_CLEAR_TYPE,
  HA_ADMIN_SUPERVISOR_RUN_TYPE,
  HA_ADMIN_SUPERVISOR_SET_TYPE,
  HA_ADMIN_SUPERVISOR_TYPE,
  HA_ADMIN_SUPERVISOR_UNDO_TYPE,
  parseSupervisor,
  type SupervisorRow,
} from '../../../services/supervisorProtocol';
import { STATUS_DOT, type StatusTone } from '../statusTone';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { HaSupervisorChat } from './HaSupervisorChat';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const SUPERVISOR_MESSAGE = { type: HA_ADMIN_SUPERVISOR_TYPE };
// While the AI answers a question, the page asks for its answer this often.
const ASKING_POLL_MS = 3000;

const OUTCOME_TONE: Record<SupervisorRow['outcome'], StatusTone> = { fixed: 'ok', failed: 'danger', reported: 'warn' };

const KIND_TEXT: Record<string, TranslationKey> = {
  reloaded: 'haSettings.supervisor.kind.reloaded',
  reload_failed: 'haSettings.supervisor.kind.reloadFailed',
  gave_up: 'haSettings.supervisor.kind.gaveUp',
  log_error: 'haSettings.supervisor.kind.logError',
  repair: 'haSettings.supervisor.kind.repair',
};

const ENTRY_KINDS = new Set(['reloaded', 'reload_failed', 'gave_up']);

/** What one journal row says, in the reader's language. */
export function useSupervisorRowText() {
  const { t } = useI18n();
  return (row: SupervisorRow) => {
    if (row.source === 'ai' || row.kind === 'ai' || row.kind.startsWith('ai_') || row.kind === 'undone') {
      return row.message ? `${row.title ? `${row.title}: ` : ''}${row.message}` : (row.title ?? row.subject);
    }
    const key = KIND_TEXT[row.kind];
    if (!key) return row.subject;
    const reason = row.detail === 'dark' ? t('haSettings.supervisor.reason.dark') : t('haSettings.supervisor.reason.failed');
    return t(key, { name: row.subject, reason, text: (row.message ?? '').split('\n')[0] ?? '' });
  };
}

export function HaSupervisorPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, SUPERVISOR_MESSAGE, parseSupervisor);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [openId, setOpenId] = useState<string | null>(null);
  const dateTime = useHaDateTime();
  const rowText = useSupervisorRowText();
  const asking = state.status === 'ready' && state.value.asking;

  useEffect(() => {
    if (!asking) return undefined;
    const timer = window.setInterval(() => void refresh(), ASKING_POLL_MS);
    return () => window.clearInterval(timer);
  }, [asking, refresh]);

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;
  const value = state.value;

  const change = async (key: string, settings: Record<string, unknown>) => {
    const answer = await action.run(key, { type: HA_ADMIN_SUPERVISOR_SET_TYPE, ...settings }, t('haSettings.supervisor.saved'));
    if (answer !== undefined) await refresh();
  };
  const runNow = async () => {
    const answer = await action.run('run', { type: HA_ADMIN_SUPERVISOR_RUN_TYPE }, null);
    if (answer === undefined) return;
    const rows = typeof answer === 'object' && answer && 'rows' in answer ? Number((answer as { rows: unknown }).rows) || 0 : 0;
    action.setFeedback({ tone: 'ok', text: t('haSettings.supervisor.ranNow', { count: rows }) });
    await refresh();
  };
  const undo = async (rowId: string) => {
    const answer = await action.run(`undo-${rowId}`, { type: HA_ADMIN_SUPERVISOR_UNDO_TYPE, row_id: rowId }, t('haSettings.supervisor.undone'));
    if (answer !== undefined) await refresh();
  };
  const clear = async () => {
    const answer = await action.run('clear', { type: HA_ADMIN_SUPERVISOR_CLEAR_TYPE }, t('haSettings.supervisor.cleared'));
    if (answer !== undefined) await refresh();
  };

  const fixed = value.journal.filter((row) => row.outcome === 'fixed').length;
  const aiStatus = !value.ai.active
    ? t('haSettings.supervisor.ai.none')
    : t('haSettings.supervisor.ai.status', { entity: value.ai.active, count: value.ai.callsToday, limit: value.ai.dailyLimit });

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">
        {t('haSettings.supervisor.intro', { minutes: value.intervalMinutes })}
      </p>
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        <li className="flex min-h-14 items-center gap-3 px-4 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{t('haSettings.supervisor.enabled')}</span>
            <span className="block text-xs text-[color:var(--ui-text-secondary)]">
              {value.lastRun ? t('haSettings.supervisor.lastRun', { time: dateTime(value.lastRun) }) : t('haSettings.supervisor.notYet')}
            </span>
          </span>
          <GlassToggle
            checked={value.enabled}
            label={t('haSettings.supervisor.enabled')}
            busy={action.busyKey === 'enabled'}
            disabled={action.busyKey !== null}
            onChange={(on) => void change('enabled', { enabled: on })}
          />
        </li>
        <li className="flex min-h-14 items-center gap-3 px-4 py-2">
          <Bot size={18} aria-hidden="true" className="shrink-0 text-[color:var(--ui-text-secondary)]" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{t('haSettings.supervisor.ai.title')}</span>
            <span className="block break-words text-xs text-[color:var(--ui-text-secondary)]">{aiStatus}</span>
          </span>
          <GlassToggle
            checked={value.ai.enabled}
            label={t('haSettings.supervisor.ai.title')}
            busy={action.busyKey === 'ai'}
            disabled={action.busyKey !== null || !value.enabled}
            onChange={(on) => void change('ai', { ai_enabled: on })}
          />
        </li>
      </ul>

      <HaSupervisorChat value={value} action={action} refresh={refresh} onUndo={(rowId) => void undo(rowId)} />
      <HaAdminFeedbackLine feedback={action.feedback} />

      {value.ignored.length > 0 ? (
        <section className="space-y-2">
          <p className="text-sm font-semibold">{t('haSettings.supervisor.ignored')}</p>
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {value.ignored.map((item) => (
              <li key={item.entryId} className="flex min-h-12 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                <HaSmallButton
                  busy={action.busyKey === `unignore-${item.entryId}`}
                  onClick={() => void change(`unignore-${item.entryId}`, { unignore: item.entryId })}
                >
                  {t('haSettings.supervisor.unignore')}
                </HaSmallButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div>
        <HaListHeader
          text={
            value.journal.length === 0
              ? t('haSettings.supervisor.empty')
              : t('haSettings.supervisor.summary', { count: value.journal.length, fixed })
          }
          busy={state.refreshing}
          onRefresh={() => void refresh()}
        >
          <HaSmallButton busy={action.busyKey === 'run'} disabled={action.busyKey !== null} onClick={() => void runNow()}>
            {t('haSettings.supervisor.runNow')}
          </HaSmallButton>
          {value.journal.length > 0 ? (
            <HaSmallButton busy={action.busyKey === 'clear'} disabled={action.busyKey !== null} onClick={() => void clear()}>
              {t('haSettings.supervisor.clear')}
            </HaSmallButton>
          ) : null}
        </HaListHeader>
        {value.journal.length > 0 ? (
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {value.journal.map((row) => {
              const open = openId === row.id;
              const ignorable = row.entryId && ENTRY_KINDS.has(row.kind) && !value.ignored.some((item) => item.entryId === row.entryId);
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : row.id)}
                    className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)]"
                  >
                    <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[OUTCOME_TONE[row.outcome]]}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm ${open ? 'whitespace-pre-wrap break-words' : 'line-clamp-3 break-words'}`}>
                        {rowText(row)}
                      </span>
                      <span className="mt-1 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                        {[
                          row.source === 'ai' ? t('haSettings.supervisor.byAi') : t('haSettings.supervisor.byRules'),
                          t(`haSettings.supervisor.outcome.${row.outcome}` as TranslationKey),
                          dateTime(row.at),
                        ]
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
                      {row.detail && row.detail !== 'dark' && row.detail !== 'failed' ? (
                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-[color:var(--ui-fill-tertiary)] p-3 text-[11px] leading-5">
                          {row.detail}
                        </pre>
                      ) : null}
                      {row.undoable ? (
                        <HaSmallButton
                          busy={action.busyKey === `undo-${row.id}`}
                          disabled={action.busyKey !== null}
                          onClick={() => void undo(row.id)}
                        >
                          {t('haSettings.supervisor.undo')}
                        </HaSmallButton>
                      ) : null}
                      {ignorable ? (
                        <HaSmallButton
                          busy={action.busyKey === `ignore-${row.entryId}`}
                          onClick={() => void change(`ignore-${row.entryId}`, { ignore: row.entryId })}
                        >
                          {t('haSettings.supervisor.ignore')}
                        </HaSmallButton>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
