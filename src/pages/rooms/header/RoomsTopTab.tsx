// One room in the header's row of room chips. A room this browser made, not
// Home Assistant, carries a dot.
import type { RoomTab } from '../roomsTypes';
import { cn } from '../../../utils/cn';

export function RoomsTopTab({
  tab,
  isActive,
  onClick,
}: {
  tab: RoomTab;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={cn('rooms-room-chip', isActive && 'rooms-room-chip-active')}
    >
      <span className="truncate">{tab.name}</span>
      {tab.source === 'custom' ? (
        <span className="ml-2 inline-flex h-1.5 w-1.5 rounded-full bg-[color:var(--ui-accent)]" />
      ) : null}
    </button>
  );
}
