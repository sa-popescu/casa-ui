import { useId, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, Trash2, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';

/**
 * The small controls the profile editor is built from: a labelled field, a
 * "pick several from a list" chip row, move and remove buttons for a row of
 * a list (no dragging, so one finger or a keyboard does everything), and the
 * card every section of the editor sits in.
 */

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="cx-pe-field">
      <label className="cx-pe-field__label" htmlFor={id}>{label}</label>
      {children(id)}
      {hint ? <p className="cx-pe-hint">{hint}</p> : null}
    </div>
  );
}

// Home Assistant's domains Casa UI has names for (settings.domains.*).
const NAMED_DOMAINS = new Set([
  'alarm_control_panel', 'binary_sensor', 'button', 'camera', 'climate', 'cover', 'fan', 'humidifier', 'light', 'lock',
  'media_player', 'select', 'sensor', 'siren', 'switch', 'update', 'vacuum', 'weather',
]);

/** A domain as the household reads it, with Home Assistant's own word beside it. */
export function useDomainLabel() {
  const { t } = useI18n();
  return (domain: string) => (NAMED_DOMAINS.has(domain) ? `${t(`settings.domains.${domain}` as TranslationKey)} (${domain})` : domain);
}

type PickManyProps = {
  label: string;
  values: readonly string[];
  options: readonly string[];
  optionLabel?: (value: string) => string;
  // What the empty list's picker says: "any" for a condition, where nothing
  // picked means anything goes; a list where nothing means none says otherwise.
  emptyLabel?: string;
  onChange: (values: string[]) => void;
};

/** Several values picked from what the house has; a value no longer in the house stays until removed. */
export function PickMany({ label, values, options, optionLabel = (value) => value, emptyLabel, onChange }: PickManyProps) {
  const { t } = useI18n();
  const id = useId();
  const free = options.filter((option) => !values.includes(option));
  return (
    <div className="cx-pe-field">
      <label className="cx-pe-field__label" htmlFor={id}>{label}</label>
      <div className="cx-pe-picks">
        {values.map((value) => (
          <span key={value} className="cx-pe-pick">
            {optionLabel(value)}
            <button type="button" aria-label={t('equipment.types.removeValue', { name: optionLabel(value) })} onClick={() => onChange(values.filter((entry) => entry !== value))}>
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        ))}
        <select
          id={id}
          className="cx-pe-input cx-pe-input--add"
          value=""
          disabled={free.length === 0}
          onChange={(event) => event.target.value && onChange([...values, event.target.value])}
        >
          <option value="">{values.length === 0 ? emptyLabel ?? t('equipment.types.pickAny') : t('equipment.types.pickAdd')}</option>
          {free.map((option) => (
            <option key={option} value={option}>{optionLabel(option)}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

type RowActionsProps = { name: string; index: number; count: number; onMove?: (to: number) => void; onRemove?: () => void };

/** Up, down and remove for one row of a list, named after the row for screen readers. */
export function RowActions({ name, index, count, onMove, onRemove }: RowActionsProps) {
  const { t } = useI18n();
  return (
    <span className="cx-pe-row-actions">
      {onMove ? (
        <>
          <button type="button" className="cx-pe-icon" disabled={index === 0} aria-label={t('equipment.types.moveUp', { name })} onClick={() => onMove(index - 1)}>
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button type="button" className="cx-pe-icon" disabled={index === count - 1} aria-label={t('equipment.types.moveDown', { name })} onClick={() => onMove(index + 1)}>
            <ArrowDown size={16} aria-hidden="true" />
          </button>
        </>
      ) : null}
      {onRemove ? (
        <button type="button" className="cx-pe-icon" aria-label={t('equipment.types.remove', { name })} onClick={onRemove}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

/** A list with one item moved to another place. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

type SectionCardProps = {
  title: string;
  hint?: string;
  // Differs from what Casa UI ships; with onReset, offers to go back to it.
  modified?: boolean;
  onReset?: () => void;
  children: ReactNode;
};

export function SectionCard({ title, hint, modified = false, onReset, children }: SectionCardProps) {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <section className="cx-eq-panel cx-pe-section" aria-labelledby={titleId}>
      <div className="cx-pe-section__head">
        <h2 id={titleId} className="cx-eq-panel__title">
          {title}
          {modified ? <span className="cx-eq-badge">{t('equipment.types.kind.modified')}</span> : null}
        </h2>
        {modified && onReset ? (
          <button type="button" className="ui-button cx-pe-reset" onClick={onReset}>
            <RotateCcw size={14} aria-hidden="true" />
            {t('equipment.types.resetSection')}
          </button>
        ) : null}
      </div>
      {hint ? <p className="cx-pe-hint">{hint}</p> : null}
      {children}
    </section>
  );
}
