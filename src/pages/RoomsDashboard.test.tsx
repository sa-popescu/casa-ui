import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RoomsDashboard } from './RoomsDashboard';

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

// Rooms only exist when Home Assistant reports areas, so the permission cases
// render against one real area.
const HA_AREAS = [{ area_id: 'kitchen', name: 'Cucina' }];

function renderRooms(canManageRooms: boolean) {
  return render(
    <RoomsDashboard
      haConnected
      canManageRooms={canManageRooms}
      haAreas={HA_AREAS}
      haStates={{}}
    />,
  );
}

describe('RoomsDashboard permissions', () => {
  it('collapses the room header while keeping native touch scrolling', () => {
    const { container } = renderRooms(false);
    const dashboard = container.querySelector<HTMLElement>('.rooms-dashboard');
    const header = screen.getByTestId('rooms-page-header');
    const titleScroller = screen.getByTestId('rooms-title-scroller');

    expect(header.getAttribute('data-compact')).toBe('false');
    expect(titleScroller.className).toContain('touch-auto');

    // jsdom reports zero for both, and the header refuses to collapse on a page
    // with no slack: collapsing removes the details row, which would shorten the
    // page and undo the very scroll that triggered it.
    Object.defineProperty(dashboard!, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(dashboard!, 'clientHeight', { configurable: true, value: 800 });

    dashboard!.scrollTop = 64;
    fireEvent.scroll(dashboard!);
    expect(header.getAttribute('data-compact')).toBe('true');

    // Entry and exit are deliberately different, so a value between them holds
    // the current state instead of flipping.
    dashboard!.scrollTop = 40;
    fireEvent.scroll(dashboard!);
    expect(header.getAttribute('data-compact')).toBe('true');

    dashboard!.scrollTop = 0;
    fireEvent.scroll(dashboard!);
    expect(header.getAttribute('data-compact')).toBe('false');
  });

  it('does not collapse when the page has too little to scroll', () => {
    const { container } = renderRooms(false);
    const dashboard = container.querySelector<HTMLElement>('.rooms-dashboard');
    const header = screen.getByTestId('rooms-page-header');

    // A page barely taller than the viewport: collapsing would remove more
    // height than there is slack, bouncing the header open and shut.
    Object.defineProperty(dashboard!, 'scrollHeight', { configurable: true, value: 880 });
    Object.defineProperty(dashboard!, 'clientHeight', { configurable: true, value: 800 });

    dashboard!.scrollTop = 70;
    fireEvent.scroll(dashboard!);
    expect(header.getAttribute('data-compact')).toBe('false');
  });

  it('does not invent rooms when the Home Assistant registry is empty', () => {
    render(
      <RoomsDashboard
        haConnected
        canManageRooms
        haAreas={[]}
        haStates={{}}
      />,
    );

    expect(screen.getByText('No rooms configured')).not.toBeNull();
    expect(screen.queryByText('Soggiorno')).toBeNull();
    expect(screen.queryByText('Camera')).toBeNull();
    expect(screen.queryByText('Cucina')).toBeNull();
    expect(screen.queryByText('Bagno')).toBeNull();
  });

  it('keeps room management entry points hidden for a limited user', () => {
    renderRooms(false);

    expect(screen.queryByRole('button', { name: /^Aggiungi dispositivi$/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Open floor list/i }));

    expect(screen.queryByRole('button', { name: /Modifica piano/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Elimina piano/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add a floor/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Manage or add a room/i })).toBeNull();
  });

  it('exposes local room management to an authorized dashboard editor', () => {
    renderRooms(true);

    fireEvent.click(screen.getByRole('button', { name: /Open floor list/i }));

    expect(screen.getByRole('button', { name: /Add a floor/i })).not.toBeNull();
    expect(screen.getByRole('button', { name: /Manage or add a room/i })).not.toBeNull();
  });
});
