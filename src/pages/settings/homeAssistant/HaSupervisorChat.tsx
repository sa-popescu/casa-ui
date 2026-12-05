// Writing to the supervisor's AI (custom_components/casaui/supervisor.py,
// casaui/ha/supervisor_ask): a question in the owner's words, or "Fix the
// errors now". The AI reads it with every problem in the log, answers, and
// works on what the question is about; its answer comes into the
// conversation a little later (the page asks again while it is busy), with
// an undo for each change it made.

import { useEffect, useRef, useState } from 'react';
import { Bot, LoaderCircle, SendHorizontal, Wrench } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_ADMIN_SUPERVISOR_ASK_TYPE,
  HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE,
  SUPERVISOR_ASK_MAX,
  type SupervisorAskMode,
  type SupervisorRow,
  type SupervisorState,
} from '../../../services/supervisorProtocol';
import { HaSmallButton, useHaDateTime } from './HaAdminParts';
import type { useHaAdminAction } from './useHaAdmin';

type HaAdminAction = ReturnType<typeof useHaAdminAction>;

const BUBBLE = 'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-6';

export function HaSupervisorChat({
  value,
  action,
  refresh,
  onUndo,
}: {
  value: SupervisorState;
  action: HaAdminAction;
  refresh: () => Promise<void>;
  onUndo: (rowId: string) => void;
}) {
  const { t } = useI18n();
  const dateTime = useHaDateTime();
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLOListElement | null>(null);
  const ready = value.ai.enabled && Boolean(value.ai.active);
  const busy = value.asking || action.busyKey === 'ask';
  const rows = new Map<string, SupervisorRow>(value.journal.map((row) => [row.id, row]));
  const lastId = value.chat.at(-1)?.id;

  // The newest message in view, as in any conversation (the list scrolls, not the page).
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lastId, value.asking]);

  const ask = async (message: string, mode: SupervisorAskMode) => {
    const text = message.trim();
    if (!text || busy) return;
    const answer = await action.run('ask', { type: HA_ADMIN_SUPERVISOR_ASK_TYPE, message: text, mode }, null);
    if (answer === undefined) return;
    if (mode === 'chat') setDraft('');
    await refresh();
  };
  const clear = async () => {
    const answer = await action.run('chat-clear', { type: HA_ADMIN_SUPERVISOR_CHAT_CLEAR_TYPE }, null);
    if (answer !== undefined) await refresh();
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-semibold">{t('haSettings.supervisor.chat.title')}</p>
        {value.chat.length > 0 && !busy ? (
          <HaSmallButton disabled={action.busyKey !== null} busy={action.busyKey === 'chat-clear'} onClick={() => void clear()}>
            {t('haSettings.supervisor.chat.clear')}
          </HaSmallButton>
        ) : null}
      </div>
      <div className="dashboard-content-surface space-y-3 rounded-xl p-3">
        {value.chat.length === 0 && !value.asking ? (
          <p className="text-sm leading-6 text-[color:var(--ui-text-secondary)]">{t('haSettings.supervisor.chat.hint')}</p>
        ) : (
          <ol ref={listRef} className="max-h-[28rem] space-y-2 overflow-y-auto" aria-live="polite">
            {value.chat.map((message) => {
              const mine = message.role === 'person';
              const undoable = message.rows.map((id) => rows.get(id)).filter((row): row is SupervisorRow => Boolean(row?.undoable));
              return (
                <li key={message.id} className={`flex flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
                  <span className="px-1 text-[11px] text-[color:var(--ui-text-tertiary)]">
                    {[mine ? t('haSettings.supervisor.chat.you') : t('haSettings.supervisor.byAi'), dateTime(message.at)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <p
                    className={`${BUBBLE} ${
                      mine
                        ? 'bg-[color:rgb(var(--ui-accent-rgb)/0.16)] text-[color:var(--ui-text-primary)]'
                        : 'bg-[color:var(--ui-fill-tertiary)]'
                    }`}
                  >
                    {message.text}
                  </p>
                  {undoable.length > 0 ? (
                    <div className="flex flex-wrap gap-2 pl-1">
                      {undoable.map((row) => (
                        <HaSmallButton
                          key={row.id}
                          busy={action.busyKey === `undo-${row.id}`}
                          disabled={action.busyKey !== null}
                          onClick={() => onUndo(row.id)}
                        >
                          {undoable.length > 1 ? t('haSettings.supervisor.chat.undoOne', { name: row.subject }) : t('haSettings.supervisor.undo')}
                        </HaSmallButton>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
            {value.asking ? (
              <li className="flex items-start">
                <p className={`${BUBBLE} inline-flex items-center gap-2 bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]`}>
                  <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
                  {t('haSettings.supervisor.chat.thinking')}
                </p>
              </li>
            ) : null}
          </ol>
        )}

        {ready ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(draft, 'chat');
            }}
          >
            <textarea
              className="ui-input w-full min-w-0 resize-none rounded-xl px-3 py-2 text-sm leading-6 outline-none"
              rows={2}
              maxLength={SUPERVISOR_ASK_MAX}
              value={draft}
              aria-label={t('haSettings.supervisor.chat.title')}
              placeholder={t('haSettings.supervisor.chat.placeholder')}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void ask(draft, 'chat');
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || !draft.trim()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[color:var(--ui-accent-strong)] px-4 text-xs font-semibold text-[color:var(--ui-accent-contrast)] transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-45"
              >
                {action.busyKey === 'ask' ? (
                  <LoaderCircle size={13} aria-hidden="true" className="animate-spin" />
                ) : (
                  <SendHorizontal size={13} aria-hidden="true" />
                )}
                {t('haSettings.supervisor.chat.send')}
              </button>
              <HaSmallButton disabled={busy || action.busyKey !== null} onClick={() => void ask(t('haSettings.supervisor.chat.fixMessage'), 'fix')}>
                <Wrench size={12} aria-hidden="true" />
                {t('haSettings.supervisor.chat.fixNow')}
              </HaSmallButton>
            </div>
          </form>
        ) : (
          <p className="flex items-start gap-2 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
            <Bot size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {value.ai.active ? t('haSettings.supervisor.chat.off') : t('haSettings.supervisor.ai.none')}
          </p>
        )}
      </div>
    </section>
  );
}
