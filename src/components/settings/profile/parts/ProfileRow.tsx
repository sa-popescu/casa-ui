// One row of a Profile group: an icon tile, a title and a subtitle, an
// optional value on the right, and a chevron when the row opens something.

import { ChevronRight, type LucideIcon } from 'lucide-react';
import { TONE_ICON_CLASS } from './profileToneClasses';

type ProfileRowProps = {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  value?: string;
  onClick?: () => void;
  tone?: 'default' | 'success' | 'warning';
};

export function ProfileRow({
  icon: Icon,
  title,
  subtitle,
  value,
  onClick,
  tone = 'default',
}: ProfileRowProps) {
  const content = (
    <>
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
          tone === 'success'
            ? TONE_ICON_CLASS.success
            : tone === 'warning'
              ? TONE_ICON_CLASS.warning
              : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
        }`}
      >
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold tracking-[-0.01em] text-[color:var(--ui-text-primary)]">
          {title}
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">
          {subtitle}
        </span>
      </span>
      {value ? (
        <span className="max-w-[38%] truncate text-right text-xs font-semibold text-[color:var(--ui-text-secondary)]">
          {value}
        </span>
      ) : null}
      {onClick ? <ChevronRight size={17} className="shrink-0 text-[color:var(--ui-text-tertiary)]" /> : null}
    </>
  );

  const className =
    'flex min-h-[4.4rem] w-full items-center gap-3 px-4 py-3 text-left transition-colors';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] active:bg-[color:var(--ui-fill-secondary)]`}
      >
        {content}
      </button>
    );
  }

  return <div className={className}>{content}</div>;
}
