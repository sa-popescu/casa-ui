import { ListChecks } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { TodoListSection } from './TodoListSection';
import type { Agenda } from './useAgenda';
import './agenda.css';

/** Every list and reminders list of the house, each with what is left on it. Apart from the calendar. */
export function ListsSheet({ open, onClose, agenda }: { open: boolean; onClose: () => void; agenda: Agenda }) {
  const { t } = useI18n();
  return (
    <DetailSheet open={open} onClose={onClose} title={t('agenda.listsSheetTitle')} icon={ListChecks} tone="cool" closeLabel={t('compact.nav.close')}>
      <div className="cx-detail cx-agenda">
        {agenda.lists.length === 0 ? <p className="cx-family-empty">{t('agenda.noLists')}</p> : null}
        {agenda.lists.map((source) => (
          <TodoListSection
            key={source.entityId}
            source={source}
            list={agenda.todo?.find((entry) => entry.entityId === source.entityId) ?? null}
            onAdd={(summary) => agenda.addItem(source.entityId, summary)}
            onSetStatus={(uid, status) => agenda.setItemStatus(source.entityId, uid, status)}
            onRemove={(uid) => agenda.removeItem(source.entityId, uid)}
          />
        ))}
      </div>
    </DetailSheet>
  );
}
