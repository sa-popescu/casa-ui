import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { readDocumentLocale, translateForLocale } from '../i18n/I18nProvider';

export type NotificationType = 'info' | 'warning' | 'alert';

export type AppNotification = {
  id: string;
  type: NotificationType;
  message: string;
  createdAt: number;
  read: boolean;
};

export type NotificationsContextValue = {
  notifications: AppNotification[];
  unreadCount: number;
  // Returns the id of the new notification.
  addNotification: (type: NotificationType, message: string) => string;
  removeNotification: (id: string) => void;
  clearNotifications: () => void;
  markNotificationAsRead: (id: string) => void;
  markAllAsRead: () => void;
};

const NOTIFICATION_TYPES: readonly NotificationType[] = ['info', 'warning', 'alert'];
const MAX_NOTIFICATIONS = 40;

const NotificationContext = createContext<NotificationsContextValue | undefined>(undefined);

let notificationCounter = 0;

function createNotificationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  notificationCounter += 1;
  return `notification-${Date.now()}-${notificationCounter}`;
}

// The JS pages still call addNotification untyped, so the type and the message
// are checked at run time as well.
function normalizeType(type: unknown): NotificationType {
  return NOTIFICATION_TYPES.includes(type as NotificationType) ? (type as NotificationType) : 'info';
}

function normalizeMessage(message: unknown): string {
  if (typeof message === 'string' && message.trim().length > 0) {
    return message.trim();
  }
  return translateForLocale(readDocumentLocale(), 'notifications.item.default');
}

export function NotificationProvider({ children }: { children?: ReactNode }) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [announcement, setAnnouncement] = useState<AppNotification | null>(null);

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((notification) => notification.id !== id));
  }, []);

  const addNotification = useCallback((type: NotificationType, message: string) => {
    const id = createNotificationId();
    const nextNotification: AppNotification = {
      id,
      type: normalizeType(type),
      message: normalizeMessage(message),
      createdAt: Date.now(),
      read: false,
    };

    setNotifications((prev) => [nextNotification, ...prev].slice(0, MAX_NOTIFICATIONS));
    setAnnouncement(nextNotification);

    return id;
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const markNotificationAsRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((notification) =>
        notification.id === id
          ? {
              ...notification,
              read: true,
            }
          : notification,
      ),
    );
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((notification) => ({ ...notification, read: true })));
  }, []);

  const unreadCount = useMemo(
    () => notifications.reduce((count, notification) => count + (notification.read ? 0 : 1), 0),
    [notifications],
  );

  const contextValue = useMemo<NotificationsContextValue>(
    () => ({
      notifications,
      unreadCount,
      addNotification,
      removeNotification,
      clearNotifications,
      markNotificationAsRead,
      markAllAsRead,
    }),
    [
      notifications,
      unreadCount,
      addNotification,
      removeNotification,
      clearNotifications,
      markNotificationAsRead,
      markAllAsRead,
    ],
  );

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
      <div
        className="sr-only"
        role={announcement?.type === 'alert' ? 'alert' : 'status'}
        aria-live={announcement?.type === 'alert' ? 'assertive' : 'polite'}
        aria-atomic="true"
      >
        {announcement?.message ?? ''}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used inside a NotificationProvider.');
  }
  return context;
}
