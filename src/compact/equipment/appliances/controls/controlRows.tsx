// The rows an appliance page is made of: a plain row with its control, the
// bar that asks again before a change, and a button that may ask first.
import { useState, type ReactNode } from 'react';
import { useI18n } from '../../../../i18n/I18nProvider';

export function ControlRow({
  title,
  description,
  value,
  stacked = false,
  children,
}: {
  title: string;
  description?: string;
  value?: string;
  stacked?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={`cx-eq-row${stacked ? ' cx-eq-row--stacked' : ''}`}>
      <span className="cx-eq-row__text">
        <span>{title}</span>
        {description ? <span className="cx-eq-muted">{description}</span> : null}
      </span>
      {value !== undefined ? <span className="cx-eq-row__value">{value}</span> : null}
      {children ? <span className="cx-eq-row__control">{children}</span> : null}
    </li>
  );
}

/** A change asked again before it is sent, in place of the control. */
export function ConfirmBar({ text, confirmLabel, onConfirm, onCancel }: { text: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="cx-eq-confirm" role="alert">
      <span>{text}</span>
      <button type="button" className="ui-button ui-button-danger" onClick={onConfirm}>{confirmLabel}</button>
      <button type="button" className="ui-button" onClick={onCancel}>{t('equipment.cancel')}</button>
    </div>
  );
}

/** A button that runs at once, or after a confirmation for a sensitive one. */
export function ActionButton({
  label,
  confirmText,
  icon,
  disabled = false,
  onRun,
}: {
  label: string;
  confirmText?: string;
  icon?: ReactNode;
  disabled?: boolean;
  onRun: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking && confirmText) {
    return (
      <ConfirmBar
        text={confirmText}
        confirmLabel={label}
        onConfirm={() => {
          setAsking(false);
          onRun();
        }}
        onCancel={() => setAsking(false)}
      />
    );
  }
  return (
    <button type="button" className="ui-button" disabled={disabled} onClick={() => (confirmText ? setAsking(true) : onRun())}>
      {icon}
      {label}
    </button>
  );
}
