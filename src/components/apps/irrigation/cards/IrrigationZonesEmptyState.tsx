// What the zones area shows while the home has no irrigation zone.

import { Plus, Sprout } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';

type ZonesEmptyStateProps = {
  /** Omitted when the viewer cannot change the shared configuration. */
  onAddZone?: () => void;
};

/**
 * First run, and the state a home lands in after removing its last zone. It
 * says what a zone is made of — one valve or switch entity — and opens the
 * zone editor, instead of describing a garden nobody has connected yet.
 */
export function IrrigationZonesEmptyState({ onAddZone }: ZonesEmptyStateProps) {
  const { t } = useI18n();
  return (
    <div
      data-testid="irrigation-zones-empty"
      className="flex min-h-[12.25rem] flex-col items-center justify-center rounded-xl border border-dashed border-[color:var(--ui-border)] px-6 py-8 text-center"
    >
      <span className="ui-control flex h-12 w-12 items-center justify-center rounded-full">
        <Sprout className="h-5 w-5 text-[color:var(--ui-text-secondary)]" />
      </span>
      <h3 className="mt-4 text-base font-semibold text-[color:var(--ui-text-primary)]">{t('irrigation.zones.emptyTitle')}</h3>
      <p className="mt-1 max-w-sm text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('irrigation.zones.emptyDescription')}</p>
      {onAddZone ? (
        <button
          type="button"
          onClick={onAddZone}
          className="ui-button mt-4 min-h-11 gap-2 px-4 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" /> {t('irrigation.zones.emptyAction')}
        </button>
      ) : (
        <p className="mt-3 text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.emptyPermission')}</p>
      )}
    </div>
  );
}
