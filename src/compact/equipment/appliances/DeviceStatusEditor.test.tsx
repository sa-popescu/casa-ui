import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { parseApplianceSettings } from '../profiles/applianceSettings';
import { applianceHouse } from './applianceHouse.fixture';
import { discoverAppliances } from './applianceModel';
import { AppliancePage } from './AppliancePage';
import type { PageEdits } from './AppliancePageEditor';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

// The smart plug the litter box is plugged into, with what is stored for it.
function renderLitterPlug(stored?: unknown) {
  const settings = parseApplianceSettings({ devices: stored ? { 'litter-plug': stored } : {} });
  const plug = discoverAppliances({ ...applianceHouse, deviceEdits: settings.devices }).find((appliance) => appliance.id === 'litter-plug')!;
  const saved: PageEdits[] = [];
  render(
    <AppliancePage
      appliance={plug}
      areaName="Storage room"
      states={applianceHouse.states}
      run={vi.fn(async () => true)}
      isAdmin
      hidden={false}
      onBack={() => undefined}
      onSetHidden={() => undefined}
      onSavePage={async (page) => {
        saved.push(page);
        return true;
      }}
      deviceEdits={settings.devices['litter-plug']}
    />,
    { wrapper: I18nProvider },
  );
  return { saved };
}

describe('the line under the name of one appliance, in "Edit page"', () => {
  it("starts its own from the kind's, with its own words and an entity of its own, and saves it", { timeout: 15_000 }, async () => {
    const { saved } = renderLitterPlug();
    fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    const section = screen.getByRole('region', { name: 'The line under the name' });
    fireEvent.click(within(section).getByRole('radio', { name: 'Its own, on this device only' }));

    fireEvent.click(within(section).getByRole('button', { name: 'Edit part 1' }));
    fireEvent.change(within(section).getByLabelText('Words when on'), { target: { value: 'Has power' } });
    fireEvent.click(within(section).getByRole('button', { name: 'Add a part' }));
    fireEvent.change(within(section).getByLabelText('Where it reads'), { target: { value: 'entity:sensor.litiera_akos_voltage' } });
    fireEvent.click(within(section).getByRole('radio', { name: 'Number' }));
    fireEvent.change(within(section).getByLabelText('Unit'), { target: { value: 'V' } });
    expect(within(section).getByTestId('status-preview').textContent).toContain('Has power · 0 W · 225.5 V');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.status!.parts).toEqual([
      { from: { slot: 'primary' }, show: 'onOff', words: { text: { en: 'Has power' } } },
      { from: { slot: 'power' }, show: 'number', unit: 'W', step: 'auto' },
      { from: { slot: 'autoOffMinutes' }, show: 'number', words: { key: 'equipment.status.autoOff' }, when: { slot: 'autoOff' } },
      { from: { entity: 'sensor.litiera_akos_voltage' }, show: 'number', unit: 'V' },
    ]);
  });

  it("says its own line on its page, and goes back to its kind's", async () => {
    const own = { parts: [{ from: { entity: 'sensor.litiera_akos_voltage' }, show: 'number', unit: 'V', words: { text: { en: 'Mains {}' } } }] };
    const { saved } = renderLitterPlug({ status: own });
    expect(screen.getByText('Mains 225.5 V')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    const section = screen.getByRole('region', { name: 'The line under the name' });
    fireEvent.click(within(section).getByRole('radio', { name: /^As the kind Smart plug says it/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{}]));
  });
});
