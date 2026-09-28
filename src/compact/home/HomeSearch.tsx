import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, DoorOpen, Search } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import type { HomeGroup } from './homeViewModel';
import './search.css';

const MAX_RESULTS = 24;

// "Bucătărie" and "bucatarie" are the same search.
function fold(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

type HomeSearchProps = {
  open: boolean;
  onClose: () => void;
  groups: HomeGroup[];
  onOpenDevice: (widget: Widget) => void;
  onOpenRoom: (areaId: string | null) => void;
};

// Finds a device or a room on Home by name and opens it: the detail sheet for
// a device, the Rooms page for a room.
export function HomeSearch({ open, onClose, groups, onOpenDevice, onOpenRoom }: HomeSearchProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    // After the sheet has focused itself, so typing starts straight away.
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const needle = fold(query);
  const results = useMemo(() => {
    if (!needle) return { rooms: [], devices: [] };
    const rooms = groups.filter((group) => group.areaId && fold(group.title).includes(needle));
    const devices = groups
      .flatMap((group) => group.tiles.map((tile) => ({ tile, room: group.title })))
      .filter(({ tile, room }) => fold(tile.presentation.name).includes(needle) || fold(room).includes(needle))
      .slice(0, MAX_RESULTS);
    return { rooms, devices };
  }, [groups, needle]);

  const nothingFound = needle && results.rooms.length === 0 && results.devices.length === 0;

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.search.title')} closeLabel={t('compact.nav.close')}>
      <label className="cx-search-field">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('compact.search.open')}
          aria-label={t('compact.search.label')}
          autoComplete="off"
          spellCheck={false}
        />
      </label>

      {!needle ? <p className="cx-search-hint">{t('compact.search.hint')}</p> : null}
      {nothingFound ? <p className="cx-search-hint">{t('compact.search.empty', { query: query.trim() })}</p> : null}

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
        </section>
      ) : null}
    </DetailSheet>
  );
}
