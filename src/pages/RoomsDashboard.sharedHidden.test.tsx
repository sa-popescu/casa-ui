import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomsDashboard } from './RoomsDashboard';
import { at } from '../test/must';

const HIDDEN_STORAGE_KEY = 'ha.dashboard.rooms.hiddenEntitiesByRoom.v1';
const HA_AREAS = [{ area_id: 'kitchen', name: 'Cucina' }];

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

type HiddenMap = Record<string, string[]>;

function renderRooms(props: {
  canManageRooms?: boolean;
  sharedHiddenEntitiesByRoom?: HiddenMap | null;
  onPublishHiddenEntitiesByRoom?: (update: (current: HiddenMap) => HiddenMap) => Promise<unknown>;
}) {
  return render(
    <RoomsDashboard
      haConnected
      haAreas={HA_AREAS}
      haStates={{}}
      {...props}
    />,
  );
}

describe('RoomsDashboard hidden devices shared through Home Assistant', () => {
  it('publishes the hidden devices of this browser once when the house has none', async () => {
    window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify({ kitchen: ['light.ceiling'] }));
    const onPublishHiddenEntitiesByRoom = vi.fn(async (_update: (current: HiddenMap) => HiddenMap) => ({ ok: true }));
    renderRooms({ canManageRooms: true, sharedHiddenEntitiesByRoom: {}, onPublishHiddenEntitiesByRoom });

    await waitFor(() => expect(onPublishHiddenEntitiesByRoom).toHaveBeenCalledTimes(1));
    const applyChange = at(onPublishHiddenEntitiesByRoom.mock.calls, 0)[0];
    // Applied onto a house copy another device changed meanwhile, it only adds this room.
    expect(applyChange({ office: ['switch.fan'] })).toEqual({
      office: ['switch.fan'],
      kitchen: ['light.ceiling'],
    });
  });

  it('does not publish for a user who cannot manage rooms', async () => {
    window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify({ kitchen: ['light.ceiling'] }));
    const onPublishHiddenEntitiesByRoom = vi.fn(async () => ({ ok: true }));
    renderRooms({ canManageRooms: false, sharedHiddenEntitiesByRoom: {}, onPublishHiddenEntitiesByRoom });

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(onPublishHiddenEntitiesByRoom).not.toHaveBeenCalled();
  });

  it('mirrors the house value into the browser for offline use', async () => {
    window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify({ kitchen: ['light.old'] }));
    renderRooms({
      canManageRooms: true,
      sharedHiddenEntitiesByRoom: { kitchen: ['light.house'] },
      onPublishHiddenEntitiesByRoom: vi.fn(async () => ({ ok: true })),
    });

    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(HIDDEN_STORAGE_KEY) ?? '{}')).toEqual({
      kitchen: ['light.house'],
    }));
  });
});
