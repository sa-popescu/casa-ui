import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { ActivityCenter } from './ActivityCenter';
import { ActivityCenterButton } from './ActivityCenterButton';

const LIVE_ROWS = [
  // A state change: no `name`, because the websocket logbook sends none.
  { state: 'off', entity_id: 'light.dressing', when: 1788919381.411492 },
  // An external event: the sentence is Home Assistant's own.
  {
    name: 'iPhone - Andrei',
    message: 'exited zone Razmiresti (Teleorman)',
    icon: 'mdi:map-marker',
    entity_id: 'zone.razmiresti_teleorman',
    domain: 'mobile_app',
    when: 1788881270.6627376,
    context_user_id: '7572b278b4a0491391817dc0633261f4',
  },
];

const haStates = {
  'light.dressing': { rawAttributes: { friendly_name: 'Dressing spots' } },
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
});

describe('ActivityCenter', () => {
  it('asks Home Assistant for nothing at all while it is closed', () => {
    const onCallApi = vi.fn().mockResolvedValue(LIVE_ROWS);
    render(
      <I18nProvider>
        <ActivityCenterButton onCallApi={onCallApi} isConnected haStates={haStates} />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: 'Open activity' })).toBeTruthy();
    expect(onCallApi).not.toHaveBeenCalled();
  });

  it('reads one bounded window when it opens, and names what happened', async () => {
    const onCallApi = vi.fn().mockResolvedValue(LIVE_ROWS);
    render(
      <I18nProvider>
        <ActivityCenter
          isOpen
          onClose={vi.fn()}
          onCallApi={onCallApi}
          isConnected
          haStates={haStates}
          userNamesById={{ '7572b278b4a0491391817dc0633261f4': 'Andrei' }}
        />
      </I18nProvider>,
    );

    await waitFor(() => expect(onCallApi).toHaveBeenCalledTimes(1));
    const message = onCallApi.mock.calls[0][0];
    expect(message.type).toBe('logbook/get_events');
    expect(Date.parse(message.end_time) - Date.parse(message.start_time)).toBe(24 * 3600_000);

    // The friendly name came from the state map, not from the payload.
    expect(await screen.findByText('Dressing spots: Off')).toBeTruthy();
    // The external event keeps Home Assistant's own sentence, and the person
    // behind it is resolved from the user list.
    expect(screen.getByText(/exited zone Razmiresti/)).toBeTruthy();
    expect(screen.getByText(/by Andrei/)).toBeTruthy();
  });

  it('says no history is kept when the recorder answers with nothing', async () => {
    const onCallApi = vi.fn().mockResolvedValue([]);
    render(
      <I18nProvider>
        <ActivityCenter isOpen onClose={vi.fn()} onCallApi={onCallApi} isConnected />
      </I18nProvider>,
    );
    expect(
      await screen.findByText('No history is kept for these entities.'),
    ).toBeTruthy();
  });

  it('says the logbook did not answer when the request itself failed', async () => {
    const onCallApi = vi.fn().mockResolvedValue(null);
    render(
      <I18nProvider>
        <ActivityCenter isOpen onClose={vi.fn()} onCallApi={onCallApi} isConnected />
      </I18nProvider>,
    );
    expect(
      await screen.findByText('Home Assistant did not return the logbook.'),
    ).toBeTruthy();
  });

  it('asks the user to connect rather than reporting an error when offline', () => {
    const onCallApi = vi.fn();
    render(
      <I18nProvider>
        <ActivityCenter isOpen onClose={vi.fn()} onCallApi={onCallApi} isConnected={false} />
      </I18nProvider>,
    );
    expect(screen.getByText('Connect Home Assistant to see activity.')).toBeTruthy();
    expect(onCallApi).not.toHaveBeenCalled();
  });

  it('renders its copy in the active locale, including Romanian', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    const onCallApi = vi.fn().mockResolvedValue([]);
    render(
      <I18nProvider>
        <ActivityCenter isOpen onClose={vi.fn()} onCallApi={onCallApi} isConnected />
      </I18nProvider>,
    );
    // The title is rendered twice on purpose: GlassModal keeps an sr-only
    // header for assistive technology, and DashboardSidePanel draws the visible
    // one. Asserting on all matches keeps the test honest about that.
    expect((await screen.findAllByText('Activitate')).length).toBeGreaterThan(0);
    // The message arrives with the logbook answer, after the title: wait for it.
    expect(
      await screen.findByText('Pentru aceste entități nu se păstrează istoric.'),
    ).toBeTruthy();
  });
});
