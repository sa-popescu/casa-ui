import { useState, type FormEvent } from 'react';
import { Check, Circle, Plus, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { cleanTodoSummary, doneItems, openItems, type AgendaSource, type TodoItem, type TodoList, type TodoStatus } from './agendaModel';

function ItemRow({
  item,
  onSetStatus,
  onRemove,
}: {
  item: TodoItem;
  onSetStatus: (status: TodoStatus) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const done = item.status === 'completed';
  const pending = item.uid.startsWith('pending:');
  return (
    <li className="cx-people-item">
      <div className="cx-agenda-item" data-done={done || undefined}>
        <button
          type="button"
          className="cx-agenda-item__check"
          role="checkbox"
          aria-checked={done}
          disabled={pending}
          aria-label={item.summary}
          onClick={() => onSetStatus(done ? 'needs_action' : 'completed')}
        >
          {done ? <Check size={18} strokeWidth={2.5} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
          <span className="cx-agenda-item__text">{item.summary}</span>
        </button>
        <button
          type="button"
          className="cx-agenda-item__remove"
          disabled={pending}
          aria-label={t('agenda.remove', { item: item.summary })}
          onClick={onRemove}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** One list: what is left, a field to add to it, and what was done, folded. */
export function TodoListSection({
  source,
  list,
  onAdd,
  onSetStatus,
  onRemove,
}: {
  source: AgendaSource;
  list: TodoList | null;
  onAdd: (summary: string) => Promise<boolean>;
  onSetStatus: (uid: string, status: TodoStatus) => Promise<boolean>;
  onRemove: (uid: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const remaining = list ? openItems(list) : [];
  const done = list ? doneItems(list) : [];
  const run = (action: Promise<boolean>) => {
    setFailed(false);
    void action.then((ok) => setFailed(!ok));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const summary = cleanTodoSummary(draft);
    if (!summary) return;
    setDraft('');
    run(onAdd(summary));
  };
  const row = (item: TodoItem) => (
    <ItemRow
      key={item.uid}
      item={item}
      onSetStatus={(status) => run(onSetStatus(item.uid, status))}
      onRemove={() => run(onRemove(item.uid))}
    />
  );

  return (
    <section className="cx-detail-section" aria-label={source.name}>
      <h3 className="cx-detail-section__title">{source.name}</h3>
      {list === null ? (
        <p className="cx-family-empty">{t('agenda.loading')}</p>
      ) : remaining.length > 0 ? (
        <ul className="cx-glance-rooms">{remaining.map(row)}</ul>
      ) : (
        <p className="cx-family-empty">{t('agenda.listEmpty')}</p>
      )}
      <form className="cx-agenda-add" onSubmit={submit}>
        <input
          className="cx-field__input"
          type="text"
          enterKeyHint="done"
          maxLength={255}
          value={draft}
          placeholder={t('agenda.addPlaceholder')}
          aria-label={t('agenda.addTo', { list: source.name })}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="cx-agenda-add__button" disabled={!cleanTodoSummary(draft)} aria-label={t('agenda.add')}>
          <Plus size={18} aria-hidden="true" />
        </button>
      </form>
      {failed ? (
        <p className="cx-agenda-error" role="alert">
          {t('agenda.failed')}
        </p>
      ) : null}
      {done.length > 0 ? (
        <>
          <button type="button" className="cx-agenda-done-toggle" aria-expanded={showDone} onClick={() => setShowDone((value) => !value)}>
            {t('agenda.done', { count: done.length })}
          </button>
          {showDone ? <ul className="cx-glance-rooms">{done.map(row)}</ul> : null}
        </>
      ) : null}
    </section>
  );
}
