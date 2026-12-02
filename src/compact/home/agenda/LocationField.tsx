import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Place } from './agendaClient';

const SEARCH_DELAY_MS = 350;
const MIN_QUERY = 3;

/** Where a location opens: Google Maps, which on a phone is its app when it is installed. */
export function mapsUrl(location: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;
}

/**
 * An event's location: typed freely, or chosen among real places that match
 * the text (a combobox, as in a maps app). A chosen place keeps its name and
 * address; any location opens in Google Maps.
 */
export function LocationField({
  value,
  onChange,
  disabled,
  search,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  search: (query: string, language: string) => Promise<Place[] | null>;
}) {
  const { t, locale } = useI18n();
  const ids = useId();
  const [places, setPlaces] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const typed = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!typed.current) return undefined;
    const query = value.trim();
    if (query.length < MIN_QUERY) {
      setPlaces([]);
      setSearching(false);
      return undefined;
    }
    const current = ++generation.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void search(query, locale.slice(0, 2)).then((found) => {
        if (current !== generation.current) return;
        setSearching(false);
        setFailed(found === null);
        setPlaces(found ?? []);
        setActive(-1);
      });
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [locale, search, value]);

  const choose = (place: Place) => {
    typed.current = false;
    generation.current += 1;
    onChange(place.label);
    setPlaces([]);
    setOpen(false);
    setSearching(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open || places.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + step + places.length) % places.length);
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      const place = places[active];
      if (place) choose(place);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
    }
  };

  const listId = `${ids}-places`;
  const showList = open && !disabled && (places.length > 0 || searching || failed) && value.trim().length >= MIN_QUERY;

  return (
    <div className="cx-field cx-place">
      <label className="cx-field__label" htmlFor={`${ids}-input`}>
        {t('agenda.event.location')}
      </label>
      <div className="cx-place__box">
        <MapPin className="cx-place__icon" size={16} aria-hidden="true" />
        <input
          id={`${ids}-input`}
          className="cx-field__input cx-place__input"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          maxLength={255}
          placeholder={t('agenda.event.locationPlaceholder')}
          value={value}
          disabled={disabled}
          onChange={(change) => {
            typed.current = true;
            setOpen(true);
            onChange(change.target.value);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
        />
        {searching ? <Loader2 className="cx-place__spinner" size={16} aria-hidden="true" /> : null}
        {value && !disabled && !searching ? (
          <button type="button" className="cx-place__clear" aria-label={t('agenda.event.locationClear')} onClick={() => onChange('')}>
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
        {showList ? (
          <ul className="cx-place__list" id={listId} role="listbox" aria-label={t('agenda.event.locationSuggestions')}>
            {places.map((place, index) => (
              <li
                key={place.label}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className="cx-place__option"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(place)}
              >
                <MapPin size={16} aria-hidden="true" />
                <span>
                  <span className="cx-place__name">{place.name}</span>
                  {place.address ? <span className="cx-place__address">{place.address}</span> : null}
                </span>
              </li>
            ))}
            {places.length === 0 && searching ? <li className="cx-place__note">{t('agenda.event.locationSearching')}</li> : null}
            {places.length === 0 && !searching && failed ? <li className="cx-place__note">{t('agenda.event.locationOffline')}</li> : null}
            {places.length === 0 && !searching && !failed ? <li className="cx-place__note">{t('agenda.event.locationNone')}</li> : null}
          </ul>
        ) : null}
      </div>
      {value.trim() ? (
        <a className="cx-place__map" href={mapsUrl(value.trim())} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} aria-hidden="true" />
          {t('agenda.event.openInMaps')}
        </a>
      ) : null}
    </div>
  );
}
