import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { TileTone } from '../../components/compact';
import './security.css';

// The state of a lock or an alarm in words next to its icon, large enough to
// read from a step away: it is the answer people open the sheet for. A state
// that needs attention now (a jammed lock, an alarm going off) is announced as
// an alert, and an alarm going off is drawn in red.
export function SecurityState({
  icon: Icon,
  tone,
  label,
  caption,
  spinning = false,
  alert = false,
  danger = false,
}: {
  icon: LucideIcon;
  tone: TileTone;
  label: string;
  caption?: string;
  spinning?: boolean;
  alert?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      className="cx-sec-state cx-tone"
      data-tone={tone}
      data-danger={danger ? '' : undefined}
      role={alert ? 'alert' : undefined}
    >
      <span className="cx-sec-state__icon" data-spinning={spinning ? '' : undefined}>
        <Icon size={24} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="cx-sec-state__text">
        <span className="cx-sec-state__label" aria-live={alert ? undefined : 'polite'}>{label}</span>
        {caption ? <span className="cx-sec-state__caption">{caption}</span> : null}
      </span>
    </div>
  );
}

export type LogRow = {
  id: string;
  icon: LucideIcon;
  title: string;
  // Who and when: "Andrei · 14:32".
  meta: string;
  // A button at the end of the row, e.g. to play an event's clip.
  action?: { icon: LucideIcon; label: string; onClick: () => void; pressed?: boolean };
};

// What happened lately, newest first: a lock's comings and goings, a camera's
// detections.
export function LogList({ rows, label }: { rows: LogRow[]; label: string }) {
  if (rows.length === 0) return null;
  return (
    <ul className="cx-detail-list cx-sec-log" aria-label={label}>
      {rows.map((row) => {
        const Icon = row.icon;
        const Action = row.action?.icon;
        return (
          <li key={row.id} className="cx-detail-list__row cx-sec-log__row">
            <span className="cx-sec-log__icon" aria-hidden="true">
              <Icon size={16} strokeWidth={2} />
            </span>
            <span className="cx-sec-log__text">
              <span className="cx-sec-log__title">{row.title}</span>
              <span className="cx-sec-log__meta">{row.meta}</span>
            </span>
            {row.action && Action ? (
              <button
                type="button"
                className="cx-icon-button cx-sec-log__action"
                aria-label={row.action.label}
                aria-pressed={row.action.pressed}
                onClick={row.action.onClick}
              >
                <Action size={16} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// A quiet line instead of the list: loading, nothing yet, not reachable.
export function LogNote({ children }: { children: ReactNode }) {
  return (
    <p className="cx-sec-note" role="status">
      {children}
    </p>
  );
}
