// Which rooms are unfolded on a phone's Home, remembered on this device only.
// A preference of the screen, not of the house: it is not shared, backed up
// or synced, and a browser that refuses storage just starts folded.
import { useCallback, useState } from 'react';

const STORAGE_KEY = 'ha.dashboard.home.openRooms.v1';

function readOpenRooms(): Set<string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeOpenRooms(ids: Set<string>) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Private mode or blocked storage: the room still unfolds for now.
  }
}

/** Whether a room is unfolded, and a toggle that remembers it. */
export function useRoomOpen(roomId: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => readOpenRooms().has(roomId));
  const toggle = useCallback(() => {
    setOpen((current) => {
      const next = !current;
      const ids = readOpenRooms();
      if (next) ids.add(roomId);
      else ids.delete(roomId);
      writeOpenRooms(ids);
      return next;
    });
  }, [roomId]);
  return [open, toggle];
}
