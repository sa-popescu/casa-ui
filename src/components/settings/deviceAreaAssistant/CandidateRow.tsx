// One device waiting for a room in the device area assistant: its name, the
// room picker, the review step before the write, and the error if the write
// was refused.

import { CircleAlert, Loader2, MapPin } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { GlassDropdown, type GlassDropdownOption } from '../../ui/GlassDropdown';
import type { DeviceAreaCandidate } from '../deviceAreaAssignmentModel';

export function CandidateRow({
  candidate,
  areaOptions,
  selectedAreaId,
  onSelectArea,
  busy,
  disabled,
  confirming,
  onRequestConfirm,
  onCancelConfirm,
  onConfirm,
  error,
}: {
  candidate: DeviceAreaCandidate;
  areaOptions: GlassDropdownOption[];
  selectedAreaId: string;
  onSelectArea: (areaId: string) => void;
  busy: boolean;
  disabled: boolean;
  confirming: boolean;
  onRequestConfirm: () => void;
  onCancelConfirm: () => void;
  onConfirm: () => void;
  error: string | null;
}) {
  const { t } = useI18n();
  const selectedOption = areaOptions.find((option) => option.id === selectedAreaId) ?? null;
  const isSuggested =
    Boolean(candidate.suggestion) && candidate.suggestion?.areaId === selectedAreaId;
  const subtitle = [candidate.manufacturer, candidate.model].filter(Boolean).join(' · ');

  return (
    <li className="border-t border-[color:var(--ui-separator)] px-4 py-3.5 first:border-t-0 sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
          <MapPin size={16} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
            {candidate.name}
          </p>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs text-[color:var(--ui-text-secondary)]">{subtitle}</p>
          ) : null}
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            {candidate.placeableDomains.map((domain) => (
              <span
                key={domain}
                className="rounded-full bg-[color:var(--ui-fill-tertiary)] px-2 py-0.5 font-mono text-[10px] text-[color:var(--ui-text-tertiary)]"
              >
                {domain}
              </span>
            ))}
            <span className="text-[10px] text-[color:var(--ui-text-tertiary)]">
              {t('settings.deviceAreas.entityCount', { count: candidate.entityCount })}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <GlassDropdown
            options={areaOptions}
            selected={selectedOption}
            onChange={(option) => onSelectArea(option.id)}
            ariaLabel={t('settings.deviceAreas.roomFor', { device: candidate.name })}
            placeholder={t('settings.deviceAreas.chooseRoom')}
            size="compact"
            disabled={disabled || busy}
          />
        </div>
        {isSuggested ? (
          <span className="w-fit shrink-0 rounded-full bg-[color:rgb(var(--ui-accent-rgb)/0.14)] px-2.5 py-1 text-[10px] font-semibold text-[color:rgb(var(--ui-accent-rgb)/0.95)]">
            {t('settings.deviceAreas.suggested')}
          </span>
        ) : null}
        {!disabled && !confirming ? (
          <button
            type="button"
            onClick={onRequestConfirm}
            disabled={!selectedAreaId || busy}
            className="ui-button min-h-10 w-full shrink-0 px-4 text-xs font-semibold sm:w-auto"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            <span>{busy ? t('settings.deviceAreas.saving') : t('settings.deviceAreas.assign')}</span>
          </button>
        ) : null}
      </div>

      {confirming && selectedOption ? (
        // The review step: it says exactly what is about to change, and nothing
        // reaches Home Assistant until this is confirmed.
        <div className="mt-3 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3.5 py-3">
          <p className="text-xs font-semibold text-[color:var(--ui-text-primary)]">
            {t('settings.deviceAreas.confirmTitle', {
              device: candidate.name,
              room: selectedOption.name,
            })}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--ui-text-secondary)]">
            {t('settings.deviceAreas.confirmHint')}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className="ui-button min-h-9 px-3.5 text-xs font-semibold"
            >
              {t('settings.deviceAreas.confirm')}
            </button>
            <button
              type="button"
              onClick={onCancelConfirm}
              disabled={busy}
              className="min-h-9 rounded-full px-3.5 text-xs font-medium text-[color:var(--ui-text-secondary)] disabled:opacity-45"
            >
              {t('settings.deviceAreas.cancel')}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-2.5 flex items-start gap-2 text-[11px] font-medium text-[color:var(--ui-danger)]"
        >
          <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      ) : null}
    </li>
  );
}
