import React from 'react';
import { Pencil, Play, Trash2 } from 'lucide-react';
import GlassModal from '../../components/ui/GlassModal';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { buildTitle, formatDate } from './records/automationTitle';

/**
 * Every automation once: those Home Assistant runs, with the ones the builder
 * wrote carrying their sentence and the Edit and Delete actions.
 */
export function AutomationList({
  entries,
  totalCount,
  connected,
  canWrite,
  busyKey,
  deletingId,
  onToggle,
  onRun,
  onEdit,
  onEditHa,
  onDelete,
}) {
  const { t, locale } = useI18n();
  // Deleting is not undoable, so the button only arms the confirmation and the
  // record is looked up again from the current list: if it disappeared while
  // the dialog was open, there is nothing left to confirm.
  const [pendingDeleteId, setPendingDeleteId] = React.useState(null);
  const pendingDelete =
    entries.find((entry) => entry.record?.id === pendingDeleteId)?.record ?? null;

  React.useEffect(() => {
    if (pendingDeleteId !== null && !pendingDelete) {
      setPendingDeleteId(null);
    }
  }, [pendingDelete, pendingDeleteId]);

  const confirmDelete = () => {
    if (pendingDelete) {
      onDelete(pendingDelete.id);
    }
    setPendingDeleteId(null);
  };

  if (entries.length === 0) {
    return (
      <p className="cx-automations-empty">
        {totalCount === 0 ? t('automations.list.empty') : t('automations.list.noMatch')}
      </p>
    );
  }

  return (
    <>
      <ul className="cx-automation-list" aria-label={t('automations.title')}>
        {entries.map((entry) => {
          const { record, ha } = entry;
          const busy = busyKey === entry.key;
          const deleting = Boolean(record && deletingId === record.id);
          // An automation saved without a name is named after its sentence;
          // the sentence is then not repeated under it.
          const sentence = record ? buildTitle(record, t) : null;
          return (
            <li key={entry.key} className="cx-automation" aria-busy={busy || deleting ? 'true' : undefined}>
              <div className="cx-automation__head">
                <div className="cx-automation__titles">
                  <h3 className="cx-automation__name">{entry.name}</h3>
                  {record ? <span className="cx-automation__badge">{t('automations.list.badge')}</span> : null}
                </div>
                {ha ? (
                  <span className="cx-automation__switch">
                    <Switch
                      checked={ha.state === 'on'}
                      onChange={() => onToggle(entry)}
                      label={entry.name}
                      disabled={!connected || busy}
                    />
                  </span>
                ) : null}
              </div>

              {/* The sentence is the rule the builder wrote, not the
                  automation as it stands in Home Assistant now. */}
              {sentence && sentence !== entry.name ? <p className="cx-automation__sentence">{sentence}</p> : null}
              <p className="cx-automation__meta">
                {ha
                  ? t('automations.list.lastTriggered', { time: formatDate(ha.lastTriggered, t, locale) })
                  : t('automations.saved.waitingSync')}
              </p>
              {record?.event?.triggerType === 'manual_event' && record.manualEventType ? (
                <p className="cx-automation__meta">
                  {t('automations.saved.manualEvent', { eventType: record.manualEventType })}
                </p>
              ) : null}

              <div className="cx-automation__actions">
                <button
                  type="button"
                  className="cx-automation__button"
                  disabled={!connected || !ha || busy}
                  onClick={() => onRun(entry)}
                >
                  <Play size={16} strokeWidth={2} aria-hidden="true" />
                  {busy ? t('automations.saved.running') : t('automations.saved.run')}
                </button>
                {!record && ha ? (
                  // Made in Home Assistant (its editor, automations.yaml, or
                  // a YAML file, which the editor offers to move):
                  // edited as Home Assistant keeps it.
                  <button
                    type="button"
                    className="cx-automation__button"
                    disabled={!connected}
                    onClick={() => onEditHa({ configId: ha.configId, name: entry.name, entityId: ha.entityId })}
                  >
                    <Pencil size={16} strokeWidth={2} aria-hidden="true" />
                    {t('automations.saved.edit')}
                  </button>
                ) : null}
                {record ? (
                  <>
                    <button
                      type="button"
                      className="cx-automation__button"
                      disabled={!canWrite}
                      onClick={() => onEdit(record)}
                    >
                      <Pencil size={16} strokeWidth={2} aria-hidden="true" />
                      {t('automations.saved.edit')}
                    </button>
                    <button
                      type="button"
                      className="cx-automation__button"
                      data-tone="danger"
                      disabled={!canWrite || deleting}
                      onClick={() => setPendingDeleteId(record.id)}
                    >
                      <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                      {deleting ? t('automations.saved.deleting') : t('automations.saved.delete')}
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <GlassModal
        isOpen={Boolean(pendingDelete)}
        onClose={() => setPendingDeleteId(null)}
        title={t('automations.saved.confirmDelete.title', {
          name: pendingDelete?.name?.trim() || t('automations.saved.confirmDelete.fallbackName'),
        })}
        // A row linked to Home Assistant and a row that only ever existed in
        // the builder's list are not the same deletion, so they do not get the
        // same sentence.
        description={
          pendingDelete?.haConfigId
            ? t('automations.saved.confirmDelete.descriptionHa')
            : t('automations.saved.confirmDelete.descriptionLocal')
        }
        size="sm"
        variant="responsive"
        footer={(
          <>
            <button
              type="button"
              onClick={() => setPendingDeleteId(null)}
              className="cx-automations-action"
            >
              {t('automations.saved.confirmDelete.cancel')}
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              className="cx-automations-action"
              data-tone="danger"
            >
              {t('automations.saved.confirmDelete.confirm')}
            </button>
          </>
        )}
      />
    </>
  );
}

export default AutomationList;
