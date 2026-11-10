/**
 * The SOS button in the Events section's header. It only asks; the alarm is
 * triggered after the confirmation in SecuritySosConfirmModal.
 */
import { AlertTriangle } from 'lucide-react';

export function SecuritySosButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_48%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_14%,transparent)] px-3 text-xs font-semibold text-[color:var(--ui-danger)] transition hover:bg-[color:color-mix(in_srgb,var(--ui-danger)_20%,transparent)] disabled:cursor-not-allowed disabled:opacity-45"
    >
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />SOS
    </button>
  );
}
