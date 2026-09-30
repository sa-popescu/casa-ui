import { useI18n } from '../../i18n/I18nProvider';
import { useEffect, useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowLeft } from 'lucide-react';

export type NestedPageHeaderProps = {
  title: string;
  subtitle?: string;
  backLabel?: string;
  backAriaLabel?: string;
  onBack: () => void;
  trailing?: ReactNode;
  maxWidthClassName?: string;
  contentClassName?: string;
  className?: string;
  focusOnMount?: boolean;
};

// The header scrolls with its page, as every compact page header does, so it
// needs no surface of its own to sit over the content.
export function NestedPageHeader({
  title,
  subtitle,
  backLabel,
  backAriaLabel,
  onBack,
  trailing,
  maxWidthClassName = 'max-w-none',
  contentClassName,
  className,
  focusOnMount = true,
}: NestedPageHeaderProps) {
  const { t } = useI18n();
  const resolvedBackLabel = backLabel ?? t('common.back');
  const resolvedBackAriaLabel = backAriaLabel ?? resolvedBackLabel;
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!focusOnMount) {
      return;
    }
    titleRef.current?.focus({ preventScroll: true });
  }, [focusOnMount, title]);

  return (
    <header
      data-testid="nested-page-header"
      className={clsx('nested-page-header relative z-40 w-full', className)}
    >
      <div
        className={clsx(
          'relative mx-auto flex min-h-[calc(var(--app-safe-top)+4.65rem)] w-full items-center gap-3 px-4 pt-[var(--app-safe-top)] sm:min-h-[4.65rem] sm:px-6 sm:pt-0 lg:px-8',
          maxWidthClassName,
          contentClassName,
        )}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={resolvedBackAriaLabel}
          className="ui-control flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full px-0 text-sm font-semibold transition-transform active:scale-[0.96] sm:w-auto sm:rounded-xl sm:px-3"
        >
          <ArrowLeft size={17} />
          <span className="hidden sm:inline">{resolvedBackLabel}</span>
        </button>

        <div className="min-w-0 flex-1">
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="truncate text-[1.05rem] font-semibold tracking-[-0.025em] text-[color:var(--ui-text-primary)] outline-none sm:text-xl"
          >
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-0.5 truncate text-[11px] leading-4 text-[color:var(--ui-text-secondary)] sm:text-xs">
              {subtitle}
            </p>
          ) : null}
        </div>

        {trailing ? <div className="shrink-0">{trailing}</div> : null}
      </div>
    </header>
  );
}

export default NestedPageHeader;
