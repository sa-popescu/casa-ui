import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomsDashboard } from './RoomsDashboard';
import type { MockEntityStateMap } from '../types/ha';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => window.localStorage.clear());

const AREA_ID = 'debara';
const HA_AREAS = [
  { area_id: AREA_ID, name: 'Debara' },
  { area_id: 'kitchen', name: 'Kitchen' },
];

const HA_STATES: MockEntityStateMap = {
  'switch.socket_a': { state: 'on', rawAttributes: { friendly_name: 'Socket A' } },
  'switch.socket_b': { state: 'off', rawAttributes: { friendly_name: 'Socket B' } },
};

function buildCallApi() {
  return vi.fn(async (message: Record<string, unknown>) => {
    if (message.type === 'config/entity_registry/list') {
      return {
        entities: Object.keys(HA_STATES).map((entityId) => ({ entity_id: entityId, area_id: AREA_ID, device_id: null })),
      };
    }
    if (message.type === 'config/device_registry/list') return { devices: [] };
    if (message.type === 'config/floor_registry/list') return [];
    // Registry writes answer with the updated entry.
    if (message.type === 'config/entity_registry/update') return { entity_entry: { entity_id: message.entity_id } };
    if (message.type === 'config/area_registry/delete') return { success: true };
    return null;
  });
}

// The registries as the board's registry service hands them to Rooms.
const REGISTRIES = {
  entity: {
    loaded: true,
    payload: {
      entities: Object.keys(HA_STATES).map((entityId) => ({ entity_id: entityId, area_id: AREA_ID, device_id: null })),
    },
  },
  device: { loaded: true, payload: { devices: [] } },
  floor: { loaded: true, payload: [] },
};

function renderRoom(callApi = buildCallApi()) {
  const view = render(
    <RoomsDashboard
      haConnected
      canManageRooms
      haAreas={HA_AREAS}
      haStates={HA_STATES}
      onCallApi={callApi}
      registries={REGISTRIES}
      onToggleTile={vi.fn()}
    />,
  );
  return { ...view, callApi };
}

async function openSwitchesEditor() {
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Switches section' }));
  return screen.getByRole('dialog', { name: 'Switches' });
}

describe('Rooms section editor', () => {
  it('is a dialog that closes with Escape', async () => {
    renderRoom();
    const dialog = await openSwitchesEditor();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('hides a device in the room with its switch', async () => {
    const { container } = renderRoom();
    const dialog = await openSwitchesEditor();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Show Socket A in this room' }));
    const switches = container.querySelector('[data-room-section="switches"]') as HTMLElement;
    await waitFor(() => expect(switches.querySelectorAll('.cx-tile')).toHaveLength(1));
    expect(switches.textContent).not.toContain('Socket A');
  });

  it('moves devices out of the room from a visible Select mode, one plain button per row', async () => {
    const { callApi } = renderRoom();
    const dialog = await openSwitchesEditor();

    // Nothing to select until Select is on, and removing needs a selection.
    expect(within(dialog).queryByRole('button', { name: /Remove from room/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));

    const row = within(dialog).getByRole('button', { name: /^Socket A/ });
    expect(row.getAttribute('aria-pressed')).toBe('false');
    // A selectable row holds no control of its own.
    expect(row.querySelector('button, [role="switch"]')).toBeNull();
    const remove = within(dialog).getByRole('button', { name: /Remove from room/ }) as HTMLButtonElement;
    expect(remove.disabled).toBe(true);

    fireEvent.click(row);
    expect(row.getAttribute('aria-pressed')).toBe('true');
    expect(remove.disabled).toBe(false);
    fireEvent.click(remove);

    await waitFor(() => {
      expect(callApi).toHaveBeenCalledWith({
        type: 'config/entity_registry/update',
        entity_id: 'switch.socket_a',
        area_id: null,
      });
    });
    expect(callApi).not.toHaveBeenCalledWith(expect.objectContaining({ entity_id: 'switch.socket_b' }));
  });

  it('moves the selected devices to the room picked in the move pane', async () => {
    const { callApi } = renderRoom();
    const dialog = await openSwitchesEditor();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /^Socket B/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    // The current room is listed but cannot be picked.
    expect((within(dialog).getByRole('button', { name: 'Debara' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kitchen' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move device' }));
    await waitFor(() => {
      expect(callApi).toHaveBeenCalledWith({
        type: 'config/entity_registry/update',
        entity_id: 'switch.socket_b',
        area_id: 'kitchen',
      });
    });
  });
});

describe('Rooms management dialogs', () => {
  it('asks in the app’s dialog before deleting a room, never with window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { callApi } = renderRoom();
    fireEvent.click(await screen.findByRole('button', { name: /Open floor list/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a level' })).getByRole('button', { name: 'Manage or add a room' }));
    const manager = await screen.findByRole('dialog', { name: 'Manage rooms' });
    fireEvent.click(within(manager).getByRole('button', { name: 'Delete Home Assistant area: Kitchen' }));

    const confirm = await screen.findByRole('dialog', { name: 'Kitchen' });
    expect(confirm.textContent).toContain('Delete the area "Kitchen" from Home Assistant?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(callApi).toHaveBeenCalledWith({ type: 'config/area_registry/delete', area_id: 'kitchen' });
    });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('does not make a browser-only room while Home Assistant is offline', () => {
    window.localStorage.setItem(
      'ha.dashboard.rooms.customRooms.v1',
      JSON.stringify([{ id: 'custom:office', name: 'Office', createdAt: 1 }]),
    );
    render(<RoomsDashboard haConnected={false} canManageRooms haAreas={[]} haStates={{}} />);
    fireEvent.click(screen.getByRole('button', { name: /Open floor list/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Manage or add a room' }));
    const manager = screen.getByRole('dialog', { name: 'Manage rooms' });
    expect((within(manager).getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
    expect(manager.textContent).toContain('Rooms can be added only while Home Assistant is connected');
    // The room this browser already keeps can still be renamed.
    expect(within(manager).getByRole('button', { name: 'Edit room: Office' })).not.toBeNull();
  });
});
