import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronRight, DoorOpen, Search } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import type { HomeGroup } from './homeViewModel';
import './search.css';

export const MAX_SEARCH_RESULTS = 24;

// "Bucătărie" and "bucatarie" are the same search.
function fold(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// The three forms the counted phrases come in (see shellTranslations.ts).
function pluralForm(rules: Intl.PluralRules, count: number): 'one' | 'few' | 'other' {
  const form = rules.select(count);
  return form === 'one' || form === 'few' ? form : 'other';
}

type HomeSearchProps = {
  open: boolean;
  onClose: () => void;
  groups: HomeGroup[];
  onOpenDevice: (widget: Widget) => void;
  onOpenRoom: (areaId: string | null) => void;
};

// Finds a device or a room on Home by name and opens it: the detail sheet for
// a device, the Rooms page for a room. The arrow keys move between the field
// and the results; typing on a result goes back to the field.
export function HomeSearch({ open, onClose, groups, onOpenDevice, onOpenRoom }: HomeSearchProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const hintId = useId();
  const plural = useMemo(() => new Intl.PluralRules(locale), [locale]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    // After the sheet has focused itself, so typing starts straight away.
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const needle = fold(query);
  const results = useMemo(() => {
    if (!needle) return { rooms: [], devices: [], deviceTotal: 0 };
    const rooms = groups.filter((group) => group.areaId && fold(group.title).includes(needle));
    const matches = groups
      .flatMap((group) => group.tiles.map((tile) => ({ tile, room: group.title })))
      .filter(({ tile, room }) => fold(tile.presentation.name).includes(needle) || fold(room).includes(needle));
    return { rooms, devices: matches.slice(0, MAX_SEARCH_RESULTS), deviceTotal: matches.length };
  }, [groups, needle]);

  const shownCount = results.rooms.length + results.devices.length;
  const nothingFound = Boolean(needle) && shownCount === 0;
  const isTruncated = results.deviceTotal > results.devices.length;
  const emptyMessage = t('compact.search.empty', { query: query.trim() });

  const resultButtons = () =>
    Array.from(resultsRef.current?.querySelectorAll<HTMLButtonElement>('.cx-search-result') ?? []);

  const handleFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowDown') return;
    const [first] = resultButtons();
    if (!first) return;
    event.preventDefault();
    first.focus();
  };

  const handleResultsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = resultButtons();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const focusAt = (next: number) => {
      event.preventDefault();
      buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        focusAt(index + 1);
        return;
      case 'ArrowUp':
        if (index === 0) {
          event.preventDefault();
          inputRef.current?.focus();
        } else {
          focusAt(index - 1);
        }
        return;
      case 'Home':
        focusAt(0);
        return;
      case 'End':
        focusAt(buttons.length - 1);
        return;
      default:
        // A letter typed on a result belongs in the field; Space still opens.
        if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
          inputRef.current?.focus();
        }
    }
  };

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.search.title')} closeLabel={t('compact.nav.close')} size="full">
      <label className="cx-search-field">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleFieldKeyDown}
          placeholder={t('compact.search.open')}
          aria-label={t('compact.search.label')}
          aria-describedby={hintId}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
        />
      </label>
      <span id={hintId} className="sr-only">{t('shell.search.keyboardHint')}</span>

      {/* Says how many results there are as the query changes. */}
      <p className="sr-only" role="status">
        {needle ? (nothingFound ? emptyMessage : t(`shell.search.results.${pluralForm(plural, shownCount)}`, { count: shownCount })) : ''}
      </p>

      {!needle ? <p className="cx-search-hint">{t('compact.search.hint')}</p> : null}
      {nothingFound ? <p className="cx-search-hint">{emptyMessage}</p> : null}

      <div ref={resultsRef} className="cx-search-results" onKeyDown={handleResultsKeyDown}>
        {results.rooms.length > 0 ? (
          <section className="cx-search-group" aria-label={t('compact.search.rooms')}>
            <h3 className="cx-search-group__title">{t('compact.search.rooms')}</h3>
            <ul className="cx-search-list">
              {results.rooms.map((group) => (
                <li key={group.id}>
                  <button
                    type="button"
                    className="cx-search-result"
                    onClick={() => {
                      onClose();
                      onOpenRoom(group.areaId);
                    }}
                  >
                    <span className="cx-search-result__icon" aria-hidden="true">
                      <DoorOpen size={16} />
                    </span>
                    <span className="cx-search-result__text">
                      <span className="cx-search-result__name">{group.title}</span>
                      {group.readings.length > 0 ? <span className="cx-search-result__meta">{group.readings.join(' · ')}</span> : null}
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {results.devices.length > 0 ? (
          <section className="cx-search-group" aria-label={t('compact.search.devices')}>
            <h3 className="cx-search-group__title">{t('compact.search.devices')}</h3>
            <ul className="cx-search-list">
              {results.devices.map(({ tile, room }) => {
                const Icon = tile.presentation.icon;
                return (
                  <li key={`${room}-${tile.widget.id}`}>
                    <button
                      type="button"
                      className="cx-search-result"
                      onClick={() => {
                        onClose();
                        onOpenDevice(tile.widget);
                      }}
                    >
                      <span className="cx-search-result__icon cx-tone" data-tone={tile.presentation.tone} aria-hidden="true">
                        <Icon size={16} />
                      </span>
                      <span className="cx-search-result__text">
                        <span className="cx-search-result__name">{tile.presentation.name}</span>
                        <span className="cx-search-result__meta">{room} · {tile.presentation.status}</span>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            {isTruncated ? (
              <p className="cx-search-hint">
                {t(`shell.search.truncated.${pluralForm(plural, results.devices.length)}`, {
                  count: results.devices.length,
                  total: results.deviceTotal,
                })}
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </DetailSheet>
  );
}
