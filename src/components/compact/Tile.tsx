import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import './compact.css';

// What a device is doing, as a colour family. `off` is the neutral default;
// `unavailable` makes the tile read-only and says so.
export type TileTone = 'off' | 'light' | 'power' | 'cool' | 'heat' | 'media' | 'cover' | 'warning' | 'unavailable';

export type TileProps = {
  name: string;
  status: string;
  icon: LucideIcon;
  tone?: TileTone;
  // Two columns wide, for a device with an inline control.
  wide?: boolean;
  // The icon well toggles the device. Without a handler it is decorative.
  onToggle?: () => void;
  toggleLabel?: string;
  // Whether the device is on, announced on the toggle.
  isOn?: boolean;
  // The rest of the tile opens the device detail.
  onOpen?: () => void;
  openLabel?: string;
  // Right-hand content of a wide tile: a value, a stepper.
  trailing?: ReactNode;
  // A command is in flight.
  busy?: boolean;
};

// The one control component on Home: a fixed-height row with an icon well
// that toggles and a body that opens the detail.
export function Tile({
  name,
  status,
  icon: Icon,
  tone = 'off',
  wide = false,
  onToggle,
  toggleLabel,
  isOn,
  onOpen,
  openLabel,
  trailing,
  busy = false,
}: TileProps) {
  const unavailable = tone === 'unavailable';
  const icon = <Icon size={18} strokeWidth={2} aria-hidden="true" />;
  const text = (
    <>
      <span className="cx-tile__name">{name}</span>
      <span className="cx-tile__status">{status}</span>
    </>
  );

  return (
    <div
      className="cx-tile"
      data-tone={tone}
      data-wide={wide || undefined}
      aria-busy={busy || undefined}
      aria-disabled={unavailable || undefined}
    >
      {onToggle && !unavailable ? (
        <button
          type="button"
          className="cx-tile__icon"
          onClick={onToggle}
          aria-label={toggleLabel ?? name}
          aria-pressed={isOn}
          disabled={busy}
        >
          {icon}
        </button>
      ) : (
        <span className="cx-tile__icon">{icon}</span>
      )}

      {/* An unavailable device still opens: its detail is where to see why,
          change its room or reach all its controls. */}
      {onOpen ? (
        <button type="button" className="cx-tile__body" onClick={onOpen} aria-label={openLabel}>
          {text}
        </button>
      ) : (
        <div className="cx-tile__body">{text}</div>
      )}

      {trailing && !unavailable ? <div className="cx-tile__trailing">{trailing}</div> : null}
    </div>
  );
}

export function TileGrid({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="cx-tile-grid" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}
