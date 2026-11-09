// A power action of the System page that asks for a second tap before it runs.

import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { clamp } from '../../../../utils/values';

// Two-step confirm: first click arms a 5s countdown, a second click within the
// window runs the action. Auto-disarms when the countdown elapses.
export function DangerButton({
  icon: Icon,
  label,
  hint,
  disabled,
  onConfirm,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!armed) {
      return;
    }
    const start = Date.now();
    setRemaining(5);
    const id = window.setInterval(() => {
      const left = 5 - (Date.now() - start) / 1000;
      if (left <= 0) {
        setArmed(false);
        setRemaining(0);
        window.clearInterval(id);
      } else {
        setRemaining(left);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [armed]);

  const handleClick = () => {
    if (disabled) {
      return;
    }
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onConfirm();
  };

  const { t } = useI18n();
  const progress = clamp((remaining / 5) * 100, 0, 100);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      className={`group relative flex min-h-[4.25rem] w-full flex-col justify-center overflow-hidden rounded-lg border px-4 py-3 text-left transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        armed
          ? 'border-[color:color-mix(in_srgb,var(--ui-danger)_55%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_16%,transparent)]'
          : 'border-[color:color-mix(in_srgb,var(--ui-danger)_32%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_7%,transparent)] hover:bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)]'
      }`}
    >
      <span className="flex items-center gap-2.5">
        <Icon size={16} className="shrink-0 text-[color:var(--ui-danger)]" />
        <span className="min-w-0">
          <span
            className={`block truncate text-sm font-semibold ${
              armed ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-text-primary)]'
            }`}
          >
            {armed ? t('common.confirmCountdown', { seconds: Math.ceil(remaining) }) : label}
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
            {armed ? t('common.tapAgainToRun') : hint}
          </span>
        </span>
      </span>
      {armed ? (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-[color:color-mix(in_srgb,var(--ui-danger)_25%,transparent)]">
          <span
            className="block h-full bg-[color:var(--ui-danger)]"
            style={{ width: `${progress}%`, transition: 'width 80ms linear' }}
          />
        </span>
      ) : null}
    </button>
  );
}
