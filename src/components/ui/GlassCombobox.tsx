import {
  Combobox,
  ComboboxButton,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
} from '@headlessui/react';
import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';

type GlassComboboxProps = {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  maxOptions?: number;
  emptyLabel?: string;
  getOptionLabel?: (option: string) => string;
  getOptionDescription?: (option: string) => string | undefined;
  // 'compact' draws the redesign's solid field: 44 px tall, 12 px corners.
  variant?: 'glass' | 'compact';
  // Above a sheet (the compact ones sit at 201) the list needs its own layer.
  portalZIndex?: number;
};

const CLASSES = {
  glass: {
    label: 'mb-2 block text-xs font-medium text-[color:var(--ui-text-secondary)]',
    input:
      'liquid-glass-control btn-premium flex w-full rounded-2xl px-3.5 py-2.5 pr-10 text-left text-sm font-medium text-[color:var(--ui-text-primary)] outline-none transition duration-200 placeholder:text-[color:var(--ui-text-tertiary)] focus:border-[color:var(--ui-focus-ring)] focus:ring-2 focus:ring-[color:var(--ui-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
    button:
      'absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center text-[color:var(--ui-text-tertiary)] transition-colors hover:text-[color:var(--ui-text-primary)]',
    options:
      'liquid-glass-navigation glass-scrollbar z-50 max-h-64 w-[var(--input-width)] origin-top overflow-auto rounded-2xl p-1.5 text-sm text-[color:var(--ui-text-primary)] outline-none transition duration-150 ease-out data-[closed]:-translate-y-1 data-[closed]:scale-[0.98] data-[closed]:opacity-0',
    option: 'relative cursor-pointer select-none rounded-xl px-3 py-2.5 pr-9 transition-colors duration-150',
  },
  compact: {
    label: 'mb-2 block text-[0.8125rem] font-semibold text-[color:var(--ui-text-secondary)]',
    input:
      'flex h-11 w-full rounded-[var(--ui-radius-tile)] border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-surface-primary)] px-3 pr-11 text-left text-sm text-[color:var(--ui-text-primary)] outline-none placeholder:text-[color:var(--ui-text-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ui-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
    button:
      'absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-[var(--ui-radius-tile)] text-[color:var(--ui-text-secondary)] hover:text-[color:var(--ui-text-primary)]',
    options:
      'z-50 max-h-64 w-[var(--input-width)] origin-top overflow-auto rounded-[var(--ui-radius-tile)] border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-1 text-sm text-[color:var(--ui-text-primary)] shadow-[0_8px_24px_var(--ui-shadow)] outline-none transition duration-150 ease-out data-[closed]:opacity-0',
    option: 'relative flex min-h-11 cursor-pointer select-none flex-col justify-center rounded-lg px-3 py-2 pr-9',
  },
} as const;

function scoreOption(option: string, query: string, searchableLabel = '') {
  const normalizedOption = option.trim().toLowerCase();
  const normalizedSearchableLabel = searchableLabel.trim().toLowerCase();
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return 0;
  }
  if (normalizedOption === normalizedQuery) {
    return 1000;
  }
  if (normalizedOption.startsWith(normalizedQuery)) {
    return 900 - normalizedOption.length * 0.01;
  }
  const dotIndex = normalizedOption.indexOf(`.${normalizedQuery}`);
  if (dotIndex >= 0) {
    return 800 - dotIndex * 0.1;
  }
  const includesIndex = normalizedOption.indexOf(normalizedQuery);
  if (includesIndex >= 0) {
    return 600 - includesIndex * 0.1;
  }
  const labelIncludesIndex = normalizedSearchableLabel.indexOf(normalizedQuery);
  if (labelIncludesIndex >= 0) {
    return 500 - labelIncludesIndex * 0.1;
  }
  return Number.NEGATIVE_INFINITY;
}

export function GlassCombobox({
  value,
  options,
  onChange,
  label,
  placeholder,
  disabled = false,
  className,
  maxOptions = 80,
  emptyLabel,
  getOptionLabel = (option) => option,
  getOptionDescription,
  variant = 'glass',
  portalZIndex,
}: GlassComboboxProps) {
  const classes = CLASSES[variant];
  const { t } = useI18n();
  const resolvedPlaceholder = placeholder ?? t('platform.ui.comboboxPlaceholder');
  const resolvedEmptyLabel = emptyLabel ?? t('platform.ui.comboboxEmpty');
  const [query, setQuery] = useState('');
  const normalizedOptions = useMemo(
    () =>
      Array.from(
        new Set(
          options
            .map((option) => option.trim())
            .filter((option) => option.length > 0),
        ),
      ),
    [options],
  );
  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return normalizedOptions.slice(0, maxOptions);
    }
    return normalizedOptions
      .map((option) => ({
        option,
        score: scoreOption(option, normalizedQuery, getOptionLabel(option)),
      }))
      .filter((entry) => Number.isFinite(entry.score))
      .sort((first, second) => {
        if (second.score !== first.score) {
          return second.score - first.score;
        }
        return first.option.localeCompare(second.option);
      })
      .slice(0, maxOptions)
      .map((entry) => entry.option);
  }, [getOptionLabel, maxOptions, normalizedOptions, query]);

  return (
    <Combobox
      value={value}
      onChange={(nextValue) => {
        if (typeof nextValue === 'string') {
          onChange(nextValue);
        }
      }}
      onClose={() => setQuery('')}
      disabled={disabled}
      immediate
    >
      {({ open }) => (
        <div className={clsx('relative w-full min-w-0', className)}>
          {label ? <Combobox.Label className={classes.label}>{label}</Combobox.Label> : null}
          <div className="relative">
            <ComboboxInput
              displayValue={(selectedValue: string) => selectedValue ?? ''}
              onChange={(event) => {
                setQuery(event.target.value);
                onChange(event.target.value);
              }}
              placeholder={resolvedPlaceholder}
              className={classes.input}
            />
            <ComboboxButton className={classes.button}>
              <ChevronDown
                aria-hidden="true"
                className={clsx('h-4 w-4 transition-transform duration-200', open && 'rotate-180 text-[color:var(--ui-text-primary)]')}
              />
            </ComboboxButton>
          </div>

          <ComboboxOptions
            anchor={{ to: 'bottom start', gap: 8, padding: 12 }}
            portal
            transition
            className={classes.options}
            style={portalZIndex === undefined ? undefined : { zIndex: portalZIndex }}
          >
            {filteredOptions.length > 0 ? (
              filteredOptions.map((option) => (
                <ComboboxOption
                  key={option}
                  value={option}
                  className={({ focus, selected }) =>
                    clsx(
                      classes.option,
                      focus && 'bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-primary)]',
                      selected ? 'font-medium text-[color:var(--ui-text-primary)]' : 'text-[color:var(--ui-text-secondary)]',
                    )
                  }
                >
                  {({ selected }) => (
                    <>
                      <span className="block truncate">{getOptionLabel(option)}</span>
                      {getOptionDescription?.(option) ? (
                        <span className="mt-0.5 block truncate text-[10px] font-normal text-[color:var(--ui-text-tertiary)]">
                          {getOptionDescription(option)}
                        </span>
                      ) : null}
                      {selected ? (
                        <span className="absolute inset-y-0 right-3 flex items-center text-[color:var(--ui-accent)]">
                          <Check aria-hidden="true" className="h-4 w-4" />
                        </span>
                      ) : null}
                    </>
                  )}
                </ComboboxOption>
              ))
            ) : (
              <div className="rounded-xl px-3 py-2.5 text-[color:var(--ui-text-tertiary)]">{resolvedEmptyLabel}</div>
            )}
          </ComboboxOptions>
        </div>
      )}
    </Combobox>
  );
}

export default GlassCombobox;
