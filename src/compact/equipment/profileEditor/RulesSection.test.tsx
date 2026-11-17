import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import type { ApplianceSettingsChange, useApplianceSettings } from '../appliances/useApplianceSettings';
import { EMPTY_APPLIANCE_SETTINGS, type ApplianceSettings } from '../profiles/applianceSettings';
import { ProfilesListPage } from './ProfilesListPage';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

const house = { entities: applianceHouse.entities, devices: applianceHouse.devices, states: applianceHouse.states };

function renderKinds(initial: Partial<ApplianceSettings> = {}) {
  const saved: ApplianceSettings[] = [];
  let settings: ApplianceSettings = { ...EMPTY_APPLIANCE_SETTINGS, ...initial };
  const store = {
    loaded: true,
    settings,
    hidden: settings.hidden,
    readOnly: false,
    saveFailed: false,
    setHidden: vi.fn(async () => true),
    save: vi.fn(async (change: ApplianceSettingsChange) => {
      settings = change(settings);
      saved.push(settings);
      return 'saved' as const;
    }),
  } as ReturnType<typeof useApplianceSettings>;
  const onBack = vi.fn();
  render(<ProfilesListPage house={house} store={store} onBack={onBack} onOpen={vi.fn()} onCopy={vi.fn()} />, { wrapper: I18nProvider });
  const section = screen.getByRole('region', { name: /^Devices no kind recognises|^Appliances no kind recognises/ });
  return { saved, store, onBack, section };
}

describe('the rules for what counts as an appliance', () => {
  it('stay a draft, say what would come and go, and are saved only on Save', async () => {
    const { saved, store, section } = renderKinds();
    fireEvent.click(within(section).getByRole('switch', { name: 'Show them with a plain page' }));
    expect(store.save).not.toHaveBeenCalled();
    expect(within(section).getByRole('status').textContent).toMatch(/appliances? goe?s?: .*Pool pump/);
    fireEvent.click(within(section).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.rules).toEqual({ genericDevices: false });
  });

  it("change a domain list under Advanced, mark it changed and bring Casa UI's back", () => {
    const { section } = renderKinds();
    fireEvent.click(within(section).getByText("Advanced: Home Assistant's domains"));
    expect(within(section).getByText('In your house now: TapoDormitor')).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Remove Cameras (camera)' }));
    expect(within(section).getByRole('status').textContent).toMatch(/comes? in: TapoDormitor/);
    const originals = within(section).getAllByRole('button', { name: 'Original' });
    // The section's own and the list's.
    expect(originals).toHaveLength(2);
    fireEvent.click(originals[1]!);
    expect(within(section).queryByRole('status')).toBeNull();
  });

  it('ask before leaving with a draft, and drop it on Discard', () => {
    const { onBack, section } = renderKinds();
    fireEvent.click(within(section).getByRole('switch', { name: 'Show them with a plain page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Appliances' }));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText('You have unsaved changes. Leave without saving?')).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: 'Discard changes' }));
    expect(within(section).queryByText('Unsaved changes to the rules')).toBeNull();
  });

  it('show what the household changed as changed, and store only that', async () => {
    const { saved, section } = renderKinds({ rules: { ownedDomains: ['cover', 'lock', 'alarm_control_panel', 'media_player'] } });
    expect(within(section).getAllByText('Changed').length).toBeGreaterThan(0);
    fireEvent.click(within(section).getByRole('switch', { name: 'Show them with a plain page' }));
    fireEvent.click(within(section).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.rules).toEqual({ ownedDomains: ['cover', 'lock', 'alarm_control_panel', 'media_player'], genericDevices: false });
  });
});
