import { cleanup, fireEvent, render as renderTestingLibrary, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { sampleClientLogReport } from '../../services/clientLogProtocol.fixture';
import SettingsClientLogSection from './SettingsClientLogSection';
import { at } from '../../test/must';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

function listing(overrides: Record<string, unknown> = {}) {
  return {
    reports: [
      {
        ...sampleClientLogReport({
          device: 'Tabletă bucătărie',
          count: 3,
          stack: 'at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)\nat next (/a.js:1:1)',
        }),
        received_at: '2026-09-30T08:06:00+00:00',
        user_id: 'u1',
        user_name: 'Tabletă',
      },
      {
        ...sampleClientLogReport({ level: 'warning', kind: 'bridge', message: 'The connection to Home Assistant keeps dropping (panel bridge)', stack: null, count: 1 }),
        received_at: '2026-09-30T08:01:00+00:00',
        user_id: 'u2',
        user_name: 'Andrei',
      },
    ],
    totals: { accepted: 2, rejected: 0, throttled: 0 },
    ...overrides,
  };
}

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('SettingsClientLogSection', () => {
  it('lists the reports, newest first, with time, device, kind and message', async () => {
    const callApi = vi.fn(async () => listing());
    render(<SettingsClientLogSection connected callApi={callApi} />);

    expect(screen.getByRole('heading', { name: 'Jurnal Casa UI' })).toBeTruthy();
    await screen.findByText('Tabletă bucătărie');
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/client_log/list' }, { reportError: false, throwOnError: true });
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(at(rows, 0).textContent).toContain('Eroare netratată');
    expect(at(rows, 0).textContent).toContain('×3');
    expect(at(rows, 0).textContent).toContain('TypeError: Cannot read properties of undefined');
    // Without a device label the Home Assistant user names the device.
    expect(at(rows, 1).textContent).toContain('Andrei');
    expect(at(rows, 1).textContent).toContain('Conexiune instabilă');
  });

  it('opens a report for its details and stack, and copies it', async () => {
    render(<SettingsClientLogSection connected callApi={vi.fn(async () => listing())} />);
    const toggle = (await screen.findByText('Tabletă bucătărie')).closest('button') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/at render/)).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/at render \(\/casaui_static/)).toBeTruthy();
    expect(screen.getByText('/settings/advanced')).toBeTruthy();
    expect(screen.getByText('Chrome 131 / Android 14')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copiază raportul' }));
    await screen.findByText('Copiat în clipboard.');
    const copied = at(writeText.mock.calls, 0)[0];
    expect(copied).toContain('2026-09-30T08:06:00+00:00 error crash x3');
    expect(copied).toContain('Tabletă bucătărie (Tabletă) | Chrome 131 / Android 14 | Casa UI 0.1.0-beta.29 | /settings/advanced');
    expect(copied).toContain('    at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)');
  });

  it('copies every report at once and refreshes on request', async () => {
    const callApi = vi.fn(async () => listing());
    render(<SettingsClientLogSection connected callApi={callApi} />);
    await screen.findByText('Tabletă bucătărie');

    fireEvent.click(screen.getByRole('button', { name: 'Copiază toate rapoartele' }));
    await screen.findByText('Copiat în clipboard.');
    expect(at(writeText.mock.calls, 0)[0].split('\n\n')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Reîmprospătează jurnalul' }));
    await waitFor(() => expect(callApi).toHaveBeenCalledTimes(2));
  });

  it('keeps its buttons at 44 px and off the glass material', async () => {
    const { container } = render(<SettingsClientLogSection connected callApi={vi.fn(async () => listing())} />);
    await screen.findByText('Tabletă bucătărie');
    for (const name of ['Copiază toate rapoartele', 'Reîmprospătează jurnalul']) {
      expect(screen.getByRole('button', { name }).className).toMatch(/\bh-11\b.*\bw-11\b/);
    }
    for (const toggle of screen.getAllByRole('button', { expanded: false })) {
      expect(toggle.className).toContain('min-h-11');
    }
    expect(container.innerHTML).not.toMatch(/glass|backdrop/);
  });

  it('says when there is nothing to show', async () => {
    render(<SettingsClientLogSection connected callApi={vi.fn(async () => listing({ reports: [] }))} />);
    await screen.findByText(/Niciun raport/);
    expect(screen.getByRole('button', { name: 'Copiază toate rapoartele' }).hasAttribute('disabled')).toBe(true);
  });

  it('mentions reports the rate limit dropped', async () => {
    render(<SettingsClientLogSection connected callApi={vi.fn(async () => listing({ totals: { accepted: 2, rejected: 0, throttled: 5 } }))} />);
    await screen.findByText('5 rapoarte au fost ignorate din cauza limitei de frecvență.');
  });

  it('explains an integration that does not keep reports yet', async () => {
    const callApi = vi.fn(async () => {
      throw { code: 'unknown_command', message: 'Unknown command.' };
    });
    render(<SettingsClientLogSection connected callApi={callApi} />);
    await screen.findByText(/nu păstrează încă rapoarte/);
  });

  it('asks for a connection instead of calling Home Assistant while offline', async () => {
    const callApi = vi.fn(async () => listing());
    render(<SettingsClientLogSection connected={false} callApi={callApi} />);
    await screen.findByText('Conectează-te la Home Assistant ca să vezi rapoartele.');
    expect(callApi).not.toHaveBeenCalled();
  });

  it('tells a refusal from a failure', async () => {
    const refused = vi.fn(async () => {
      throw { code: 'unauthorized', message: 'Unauthorized' };
    });
    const { unmount } = render(<SettingsClientLogSection connected callApi={refused} />);
    await screen.findByText('Doar un administrator poate citi rapoartele.');
    unmount();

    render(<SettingsClientLogSection connected callApi={vi.fn(async () => ({ unexpected: true }))} />);
    await screen.findByText('Rapoartele nu au putut fi încărcate.');
  });
});
