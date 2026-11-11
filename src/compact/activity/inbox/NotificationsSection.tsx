// The app's own notifications in the inbox, under the things that need
// attention: each with its time and a way to remove it.
import { Bell } from 'lucide-react';
import { useNotifications } from '../../../context/NotificationProvider';
import { useI18n } from '../../../i18n/I18nProvider';
import { useSeenNotifications } from './useSeenNotifications';

export function NotificationsSection({ onSeen }: { onSeen: (id: string) => void }) {
  const { t, formatDate } = useI18n();
  const { notifications, markAllAsRead, clearNotifications, removeNotification } = useNotifications();
  const seenRef = useSeenNotifications(onSeen);
  if (notifications.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="cx-inbox-notifications">
      <div className="cx-section-header">
        <h3 id="cx-inbox-notifications" className="cx-section-header__title">{t('notifications.title')}</h3>
        <span className="cx-section-header__action flex gap-2">
          <button type="button" className="cx-link-button" onClick={markAllAsRead}>
            {t('notifications.markAllRead')}
          </button>
          <button type="button" className="cx-link-button" onClick={clearNotifications}>
            {t('notifications.clearAll')}
          </button>
        </span>
      </div>
      <ul className="cx-inbox-list">
        {notifications.map((notification) => (
          <li
            key={notification.id}
            ref={notification.read ? undefined : seenRef(notification.id)}
            className="cx-inbox-item"
            data-severity={notification.type === 'alert' ? 'critical' : notification.type === 'warning' ? 'warning' : 'info'}
            data-read={notification.read || undefined}
          >
            <span className="cx-inbox-item__icon" aria-hidden="true">
              <Bell size={16} strokeWidth={2} />
            </span>
            <div className="cx-inbox-item__body">
              <p className="cx-inbox-item__title">{notification.message}</p>
              <p className="cx-inbox-item__meta">{formatDate(notification.createdAt, { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
            <button
              type="button"
              className="cx-inbox-action"
              onClick={() => removeNotification(notification.id)}
              aria-label={t('notifications.item.remove')}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
