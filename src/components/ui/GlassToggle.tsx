import clsx from 'clsx';
import { Loader2 } from 'lucide-react';

export type GlassToggleTone = 'green' | 'blue' | 'accent';

export type GlassToggleProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  busy?: boolean;
  size?: 'default' | 'compact';
  tone?: GlassToggleTone;
  className?: string;
};

const ACTIVE_TONE_CLASS: Record<GlassToggleTone, string> = {
  green: 'ui-switch-on',
  blue: 'ui-switch-accent-on',
  accent: 'ui-switch-accent-on',
};

export function GlassToggle({
  checked,
  onChange,
  label,
  disabled = false,
  busy = false,
  size = 'default',
  tone = 'green',
  className,
}: GlassToggleProps) {
  const compact = size === 'compact';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={() => onChange(!checked)}
      className={clsx(
        'ui-switch',
        compact && 'h-7 w-12',
        checked && ACTIVE_TONE_CLASS[tone],
        busy && 'cursor-wait opacity-75',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={clsx(
          'ui-switch-thumb flex items-center justify-center',
          compact && 'left-[3px] h-[1.375rem] w-[1.375rem]',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin text-black/45" /> : null}
      </span>
    </button>
  );
}

export default GlassToggle;
