/**
 * One labelled reading, the building block of every Consumption section.
 */
import { cn } from '../../../utils/cn';
import { EMPTY_VALUE } from '../consumptionFormat';
import { MissingValue } from './MissingValue';

/** A labelled reading. A null value renders the empty marker, never a guess. */
export function Figure({
  label,
  value,
  emphasis = false,
  className,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-[0.62rem] font-semibold uppercase leading-tight tracking-[0.14em] text-[color:var(--ui-text-tertiary)] sm:text-[0.68rem]">
        {label}
      </p>
      <p
        className={cn(
          'mt-1 truncate font-bold tracking-tight text-[color:var(--ui-text-primary)]',
          emphasis ? 'text-2xl sm:text-4xl' : 'text-base sm:text-xl',
        )}
      >
        {value === EMPTY_VALUE ? <MissingValue /> : value}
      </p>
    </div>
  );
}
