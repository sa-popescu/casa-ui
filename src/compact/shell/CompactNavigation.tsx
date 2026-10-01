import { useState, type ReactNode } from 'react';
import { Home, LayoutGrid, type LucideIcon } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { formatBadgeCount } from './ShellActivity';
import './shell.css';

// One destination or action in the navigation. The shell builds these from
// the app's routes; the components only draw them.
export type CompactNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  // The page this entry leads to is on screen.
  current?: boolean;
  // A toggle that is on, e.g. edit mode.
  pressed?: boolean;
  disabled?: boolean;
  badge?: number;
  onPrefetch?: () => void;
};

type NavButtonProps = {
  item: CompactNavItem;
  // Accessible name when the label is visually hidden in the rail.
  ariaLabel?: string;
};

function NavButton({ item, ariaLabel }: NavButtonProps) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      className="cx-nav-item"
      onClick={item.onSelect}
      onPointerEnter={item.onPrefetch}
      onFocus={item.onPrefetch}
      aria-current={item.current ? 'page' : undefined}
      aria-pressed={item.pressed === undefined ? undefined : item.pressed}
      aria-label={ariaLabel}
      title={item.label}
      disabled={item.disabled}
      data-nav-id={item.id}
    >
      <span className="cx-nav-item__icon">
        <Icon size={18} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="cx-nav-item__label">{item.label}</span>
      {item.badge ? <NavBadge count={item.badge} className="cx-nav-item__badge" /> : null}
    </button>
  );
}

// A count on a navigation entry: the number on screen, and the same number
// in words for a screen reader ("Activity, 3 to look at").
function NavBadge({ count, className }: { count: number; className: string }) {
  const { t } = useI18n();
  return (
    <>
      <span className={className} aria-hidden="true">
        {formatBadgeCount(count)}
      </span>
      <span className="sr-only">, {t('shell.badge.toLookAt', { count })}</span>
    </>
  );
}

function NavList({ items, label }: { items: CompactNavItem[]; label?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="cx-nav-list" aria-label={label}>
      {items.map((item) => (
        <li key={item.id}>
          <NavButton item={item} />
        </li>
      ))}
    </ul>
  );
}

export type CompactUser = {
  name: string;
  detail?: string;
  avatarUrl?: string;
  openLabel: string;
  onOpen: () => void;
};

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first || !last) return '?';
  return (parts.length === 1 ? first.slice(0, 1) : `${first.charAt(0)}${last.charAt(0)}`).toUpperCase();
}

export function CompactAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  return (
    <span className="cx-avatar" aria-hidden="true">
      {avatarUrl ? <img src={avatarUrl} alt="" /> : initialsOf(name)}
    </span>
  );
}

type CompactSidebarProps = {
  // `sidebar` with labels from 1024 px, `rail` with icons between 768 and 1023.
  variant: 'sidebar' | 'rail';
  navLabel: string;
  brand: { title: string; subtitle?: string };
  primary: CompactNavItem[];
  secondary: CompactNavItem[];
  utility: CompactNavItem[];
  user: CompactUser;
};

export function CompactSidebar({ variant, navLabel, brand, primary, secondary, utility, user }: CompactSidebarProps) {
  return (
    <aside className="cx-sidebar" data-variant={variant} data-testid="compact-sidebar">
      <div className="cx-sidebar__brand" title={brand.title}>
        <span className="cx-sidebar__brand-icon" aria-hidden="true">
          <Home size={16} strokeWidth={2} />
        </span>
        {variant === 'sidebar' ? (
          <span className="cx-sidebar__brand-text">
            <span className="cx-sidebar__brand-title">{brand.title}</span>
            {brand.subtitle ? <span className="cx-sidebar__brand-subtitle">{brand.subtitle}</span> : null}
          </span>
        ) : null}
      </div>

      <nav aria-label={navLabel} className="flex flex-col gap-1">
        <NavList items={primary} />
        {secondary.length > 0 ? <div className="cx-nav-divider" aria-hidden="true" /> : null}
        <NavList items={secondary} />
      </nav>

      <div className="cx-sidebar__spacer" />

      <NavList items={utility} />

      <button type="button" className="cx-sidebar__user" onClick={user.onOpen} aria-label={user.openLabel} title={user.name}>
        <CompactAvatar name={user.name} avatarUrl={user.avatarUrl} />
        <span className="cx-sidebar__user-text">
          <span className="cx-sidebar__user-name">{user.name}</span>
          {user.detail ? <span className="cx-sidebar__user-detail">{user.detail}</span> : null}
        </span>
      </button>
    </aside>
  );
}

type CompactTabBarProps = {
  navLabel: string;
  // Up to four destinations; everything else goes behind "More".
  tabs: CompactNavItem[];
  more: {
    label: string;
    sheetTitle: string;
    closeLabel: string;
    items: CompactNavItem[];
    footer?: ReactNode;
  };
};

export function CompactTabBar({ navLabel, tabs, more }: CompactTabBarProps) {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreHasCurrent = more.items.some((item) => item.current);
  // What waits behind More, e.g. Activity's alerts, counted on the More tab.
  const moreBadge = more.items.reduce((total, item) => total + (item.disabled ? 0 : item.badge ?? 0), 0);

  return (
    <>
      <nav className="cx-tabbar" aria-label={navLabel} data-testid="compact-tabbar">
        {tabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className="cx-tab"
              onClick={item.onSelect}
              onPointerDown={item.onPrefetch}
              aria-current={item.current ? 'page' : undefined}
              aria-pressed={item.pressed === undefined ? undefined : item.pressed}
              disabled={item.disabled}
              data-nav-id={item.id}
            >
              <span className="cx-tab__icon">
                <Icon size={22} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="cx-tab__label">{item.label}</span>
              {item.badge ? <NavBadge count={item.badge} className="cx-count-badge cx-tab__badge" /> : null}
            </button>
          );
        })}
        <button
          type="button"
          className="cx-tab"
          onClick={() => setIsMoreOpen(true)}
          aria-expanded={isMoreOpen}
          aria-current={moreHasCurrent ? 'page' : undefined}
          data-nav-id="more"
        >
          <span className="cx-tab__icon">
            <LayoutGrid size={22} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="cx-tab__label">{more.label}</span>
          {moreBadge > 0 ? <NavBadge count={moreBadge} className="cx-count-badge cx-tab__badge" /> : null}
        </button>
      </nav>

      <DetailSheet
        open={isMoreOpen}
        onClose={() => setIsMoreOpen(false)}
        title={more.sheetTitle}
        closeLabel={more.closeLabel}
      >
        <ul className="cx-more-list">
          {more.items.map((item) => (
            <li key={item.id}>
              <NavButton
                item={{
                  ...item,
                  onSelect: () => {
                    setIsMoreOpen(false);
                    item.onSelect();
                  },
                }}
              />
            </li>
          ))}
        </ul>
        {more.footer}
      </DetailSheet>
    </>
  );
}
