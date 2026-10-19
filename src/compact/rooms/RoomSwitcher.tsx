import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, DoorOpen, Layers } from 'lucide-react';
import { DetailSheet } from '../../components/compact/DetailSheet';
import { useI18n } from '../../i18n/I18nProvider';
import './roomSwitcher.css';

export type RoomSwitcherRoom = { id: string; name: string };

type RoomSwitcherProps = {
  rooms: readonly RoomSwitcherRoom[];
  activeId: string | null;
  onSelect: (roomId: string) => void;
  // The floor shown and the way to another one, at the foot of the list.
  floor?: { label: string; onOpen: () => void };
};

/**
 * The room a phone shows and the way to another one: its name in large, which
 * opens every room as big buttons, and the rooms before and after it one tap
 * away. Replaces the row of room chips, which a thumb had to scroll and hit.
 */
export function RoomSwitcher({ rooms, activeId, onSelect, floor }: RoomSwitcherProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const index = Math.max(0, rooms.findIndex((room) => room.id === activeId));
  const active = rooms[index];
  if (!active) return null;
  const previous = rooms[(index - 1 + rooms.length) % rooms.length]!;
  const next = rooms[(index + 1) % rooms.length]!;
  const single = rooms.length < 2;

  return (
    <div className="cx-room-switcher" data-testid="room-switcher">
      <button
        type="button"
        className="cx-room-switcher__step"
        onClick={() => onSelect(previous.id)}
        disabled={single}
        aria-label={t('rooms.switcher.previous', { name: previous.name })}
        title={previous.name}
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="cx-room-switcher__current"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t('rooms.switcher.open', { name: active.name })}
      >
        <span className="cx-room-switcher__name">{active.name}</span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="cx-room-switcher__step"
        onClick={() => onSelect(next.id)}
        disabled={single}
        aria-label={t('rooms.switcher.next', { name: next.name })}
        title={next.name}
      >
        <ChevronRight size={20} aria-hidden="true" />
      </button>

      <DetailSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('rooms.switcher.title')}
        icon={DoorOpen}
        closeLabel={t('rooms.switcher.close')}
      >
        <ul className="cx-room-switcher__grid">
          {rooms.map((room) => (
            <li key={room.id}>
              <button
                type="button"
                className="cx-room-switcher__room"
                aria-pressed={room.id === active.id}
                onClick={() => {
                  onSelect(room.id);
                  setOpen(false);
                }}
              >
                {room.name}
              </button>
            </li>
          ))}
        </ul>
        {floor ? (
          <button
            type="button"
            className="cx-room-switcher__floor"
            onClick={() => {
              setOpen(false);
              floor.onOpen();
            }}
          >
            <Layers size={16} aria-hidden="true" />
            <span>{t('rooms.switcher.floor', { floor: floor.label })}</span>
          </button>
        ) : null}
      </DetailSheet>
    </div>
  );
}
