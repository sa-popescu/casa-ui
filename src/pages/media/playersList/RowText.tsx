/**
 * The two lines of a row: the player's name, and what it does.
 */
import { useI18n } from '../../../i18n/I18nProvider';

export function RowText({ name, detail, current }: { name: string; detail: string; current: boolean }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{name}</span>
      <span className="truncate text-xs font-medium text-[color:var(--ui-text-secondary)]">
        {current ? `${t('media.players.current')} · ${detail}` : detail}
      </span>
    </span>
  );
}
