import { useEffect, useId, useRef, useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { DetailSheet, Tabs } from '../../components/compact';
import { useNotifications } from '../../context/NotificationProvider';
import { useI18n } from '../../i18n/I18nProvider';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import {
  useHomeAttentionSuppressions,
  type HomeAttentionSnoozePreset,
} from '../../components/homeAttention/homeAttentionSuppressions';
import { AttentionRow } from './inbox/AttentionRow';
import { HistorySection } from './inbox/HistorySection';
import type { ActivityInboxProps, InboxTab, UndoBatch } from './inbox/inboxTypes';
import { NotificationsSection } from './inbox/NotificationsSection';
import './activity.css';

export type { ActivityInboxProps, AttentionDismissalScope } from './inbox/inboxTypes';

// The one place for "what needs me" and "what happened": Home Assistant's
// problems, the app's own notifications and the logbook, a tab apart.
export function ActivityInbox({ open, onClose, initialTab = 'attention', attention, feed }: ActivityInboxProps) {
  const { t } = useI18n();
  const { markNotificationAsRead } = useNotifications();
  const [tab, setTab] = useState<InboxTab>(initialTab);
  // Ignoring used to be final, and one mistaken tap on "Ignore all" meant
  // turning every alert back on one by one in Settings. The undo goes straight
  // to the dismissals store that onIgnore, onIgnoreAll and onSnooze write to,
  // so the inbox needs nothing more from its parent.
  const { releaseItems } = useHomeAttentionSuppressions();
  const [lastUndo, setLastUndo] = useState<UndoBatch | null>(null);
  const [restoredId, setRestoredId] = useState<string | null>(null);
  const undoButtonRef = useRef<HTMLButtonElement | null>(null);
  const attentionPanelRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef(new Map<string, HTMLLIElement>());
  const undoMessageId = useId();
  const scope = attention.dismissalScope;

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [initialTab, open]);

  // The undo belongs to this visit of the inbox.
  useEffect(() => {
    if (!open) {
      setLastUndo(null);
      setRestoredId(null);
    }
  }, [open]);

  // The button that was pressed is gone with its alert, which would drop the
  // focus to the page; it lands on Undo instead, the one useful next step.
  useEffect(() => {
    if (lastUndo) undoButtonRef.current?.focus();
  }, [lastUndo]);

  // After Undo the alert is back, and focus goes to its first action; if it
  // did not come back (it cleared meanwhile), to the first thing in the tab.
  useEffect(() => {
    if (!restoredId) return;
    const row = rowsRef.current.get(restoredId);
    const target = row?.querySelector<HTMLElement>('button')
      ?? attentionPanelRef.current?.querySelector<HTMLElement>('button');
    target?.focus();
    setRestoredId(null);
  }, [attention.items, restoredId]);

  // Notifications seen during a visit count as read once the inbox closes:
  // while it is open, the new ones keep standing out. "Mark all read" is there
  // for the rest.
  const seenNotificationsRef = useRef(new Set<string>());
  const markReadRef = useRef(markNotificationAsRead);
  markReadRef.current = markNotificationAsRead;
  useEffect(() => {
    if (!open) return undefined;
    const seen = seenNotificationsRef.current;
    return () => {
      seen.forEach((id) => markReadRef.current(id));
      seen.clear();
    };
  }, [open]);

  const handleIgnore = (item: HomeAttentionItem) => {
    attention.onIgnore(item);
    setLastUndo({ kind: 'ignore', ids: [item.id], title: item.title });
  };

  const handleIgnoreAll = () => {
    // The same rule onIgnoreAll applies: critical items are never hidden.
    const ids = attention.items.filter((item) => item.severity !== 'critical').map((item) => item.id);
    attention.onIgnoreAll();
    if (ids.length > 0) setLastUndo({ kind: 'ignore', ids });
  };

  const handleSnooze = (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => {
    attention.onSnooze(item, preset);
    setLastUndo({ kind: 'snooze', ids: [item.id], title: item.title });
  };

  const handleUndo = () => {
    if (lastUndo) {
      releaseItems(lastUndo.ids);
      setRestoredId(lastUndo.ids[0] ?? null);
    }
    setLastUndo(null);
  };

  const undoMessage = (batch: UndoBatch) => {
    if (batch.kind === 'snooze') return t('compact.activity.snoozed', { title: batch.title ?? '' });
    return batch.ids.length === 1 && batch.title
      ? t('attention.ignored.one', { title: batch.title })
      : t('attention.ignored.many', { count: batch.ids.length });
  };

  const attentionLabel = attention.items.length > 0
    ? `${t('compact.activity.tab.attention')} · ${attention.items.length}`
    : t('compact.activity.tab.attention');
  const canSuppressSome = attention.items.some((item) => item.severity !== 'critical');

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.activity.title')} closeLabel={t('activity.close')}>
      <Tabs<InboxTab>
        label={t('compact.activity.title')}
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'attention', label: attentionLabel },
          { value: 'history', label: t('compact.activity.tab.history') },
        ]}
      >
        {tab === 'attention' ? (
          <div ref={attentionPanelRef} className="flex flex-col gap-4">
            {lastUndo ? (
              <div className="cx-inbox-undo" role="status">
                <p id={undoMessageId} className="cx-inbox-undo__text">
                  {undoMessage(lastUndo)}
                  {scope ? (
                    <>
                      <br />
                      {t(scope === 'household' ? 'compact.activity.hiddenFor.household' : 'compact.activity.hiddenFor.device')}
                    </>
                  ) : null}
                </p>
                <button
                  ref={undoButtonRef}
                  type="button"
                  className="cx-inbox-action"
                  aria-describedby={undoMessageId}
                  onClick={handleUndo}
                >
                  {t('attention.undo')}
                </button>
              </div>
            ) : null}
            {attention.items.length === 0 ? (
              <p className="cx-inbox-empty">{t('compact.activity.attention.empty')}</p>
            ) : (
              <>
                {canSuppressSome && (scope || attention.items.length > 1) ? (
                  <div className="cx-inbox-actions">
                    {scope ? (
                      <p className="cx-inbox-scope">
                        {t(scope === 'household' ? 'compact.activity.scope.household' : 'compact.activity.scope.device')}
                      </p>
                    ) : null}
                    {attention.items.length > 1 ? (
                      <button type="button" className="cx-header-button" onClick={handleIgnoreAll}>
                        <CheckCheck size={16} aria-hidden="true" />
                        {t('compact.activity.ignoreAll')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <ul className="cx-inbox-list">
                  {attention.items.map((item) => (
                    <AttentionRow
                      key={item.id}
                      item={item}
                      now={attention.now}
                      rowRef={(element) => {
                        if (element) rowsRef.current.set(item.id, element);
                        else rowsRef.current.delete(item.id);
                      }}
                      onOpen={(target) => {
                        onClose();
                        attention.onOpenItem(target);
                      }}
                      onSnooze={handleSnooze}
                      onIgnore={handleIgnore}
                    />
                  ))}
                </ul>
              </>
            )}
            <NotificationsSection onSeen={(id) => seenNotificationsRef.current.add(id)} />
          </div>
        ) : (
          <HistorySection feed={feed} isOpen={open && tab === 'history'} />
        )}
      </Tabs>
    </DetailSheet>
  );
}
