import type { LucideIcon } from 'lucide-react';
import './compact.css';

type StatusChipProps = {
  value: string;
  label?: string;
  icon?: LucideIcon;
  tone?: 'neutral' | 'warning';
  // A chip with a handler is a button, e.g. an alert that opens its device.
  onClick?: () => void;
};

// One fact about the home in a pill: "19° outside", "1 of 3 home".
export function StatusChip({ value, label, icon: Icon, tone = 'neutral', onClick }: StatusChipProps) {
  const content = (
    <>
      {Icon ? (
        <span className="cx-chip__icon">
          <Icon size={16} strokeWidth={2} aria-hidden="true" />
        </span>
      ) : null}
      <span className="cx-chip__value">{value}</span>
      {label ? <span className="cx-chip__label">{label}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button type="button" className="cx-chip" data-tone={tone} onClick={onClick}>
        {content}
      </button>
    );
  }
  return (
    <div className="cx-chip" data-tone={tone}>
      {content}
    </div>
  );
}
