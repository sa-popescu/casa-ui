import { createContext, useContext } from 'react';
import { Bell } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import './shell.css';

// The Activity inbox as the shell offers it to pages. On phones the tab bar
// has room for Home, Rooms, Media, Security and More only, so Activity sits in
// each page header instead, one tap away wherever the user is.
export type ShellActivity = {
  count: number;
  onOpen: () => void;
  inPageHeaders: boolean;
};

const ShellActivityContext = createContext<ShellActivity | null>(null);

export const ShellActivityProvider = ShellActivityContext.Provider;

export function formatBadgeCount(count: number) {
  return count > 99 ? '99+' : String(count);
}

type ActivityBellButtonProps = {
  count: number;
  onOpen: () => void;
  className?: string;
};

// The bell with the number of things to look at. The number is part of the
// button's name, so a screen reader says it too.
export function ActivityBellButton({ count, onOpen, className }: ActivityBellButtonProps) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={className ? `cx-header-button ${className}` : 'cx-header-button'}
      data-icon-only
      data-testid="activity-bell"
      onClick={onOpen}
      aria-label={count > 0 ? t('compact.activity.openWithCount', { count }) : t('compact.nav.activity')}
    >
      <Bell size={18} aria-hidden="true" />
      {count > 0 ? (
        <span className="cx-count-badge cx-header-button__badge" aria-hidden="true">
          {formatBadgeCount(count)}
        </span>
      ) : null}
    </button>
  );
}

// The bell for a page header: drawn on phones only, where the page has no
// sidebar with Activity in it. Outside the shell it draws nothing.
export function PageActivityButton({ className }: { className?: string }) {
  const activity = useContext(ShellActivityContext);
  if (!activity?.inPageHeaders) return null;
  return <ActivityBellButton count={activity.count} onOpen={activity.onOpen} className={className} />;
}
