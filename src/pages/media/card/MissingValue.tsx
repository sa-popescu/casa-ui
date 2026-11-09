/**
 * The line a player card writes where a reading is missing.
 */
import { cn } from '../../../utils/cn';

/** A reading Home Assistant did not send. Never a zero, never a dash alone. */
export function MissingValue({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('text-xs font-medium text-[color:var(--ui-text-tertiary)]', className)}>
      {label}
    </span>
  );
}
