/**
 * The input of a player that has several, chosen from a dropdown.
 */
import GlassDropdown, { type GlassDropdownOption } from '../../../components/ui/GlassDropdown';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MediaControlProps } from '../mediaCommands';

export function SourceControl({ group, commands, disabled }: MediaControlProps) {
  const { t } = useI18n();
  const { targets, primary } = group;

  if (!targets.source) {
    return null;
  }

  const options: GlassDropdownOption[] = primary.metadata.sourceList.map((source) => ({
    id: source,
    name: source,
  }));
  const selected = primary.metadata.source
    ? { id: primary.metadata.source, name: primary.metadata.source }
    : null;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-[0.8125rem] font-semibold text-[color:var(--ui-text-secondary)]">
        {t('media.control.source')}
      </span>
      <div className="min-w-0 flex-1">
      <GlassDropdown
        options={options}
        selected={selected}
        size="compact"
        buttonClassName="min-h-11"
        disabled={disabled}
        ariaLabel={t('media.control.sourceAria', { name: group.name })}
        placeholder={t('media.control.sourcePlaceholder')}
        onChange={(option) => commands.selectEntitySource(targets.source as string, option.id)}
      />
      </div>
    </div>
  );
}
