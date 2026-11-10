/**
 * The line that says a security setting was not saved.
 */
import { AlertTriangle } from 'lucide-react';

/** Shown when Home Assistant did not accept a security setting change. */
export function SecuritySettingsSaveError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-[color:color-mix(in_srgb,var(--ui-danger)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_10%,transparent)] px-3 py-2 text-xs font-medium text-[color:var(--ui-danger)]"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}
