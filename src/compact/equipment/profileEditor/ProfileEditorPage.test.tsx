import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { applianceHouse } from '../appliances/applianceHouse.fixture';
import type { ApplianceSaveResult, ApplianceSettingsChange, useApplianceSettings } from '../appliances/useApplianceSettings';
import { EMPTY_APPLIANCE_SETTINGS, type ApplianceSettings } from '../profiles/applianceSettings';
import { builtInVersion } from './editorModel';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { HaApiProvider } from '../../shell/HaApiContext';
import { NEW_PROFILE, ProfileEditorPage } from './ProfileEditorPage';
import { ProfilesListPage } from './ProfilesListPage';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);
// Every test draws the whole editor (seven sections, a preview of the house):
// past the default 5 s when the machine is busy with the rest of the suite.
vi.setConfig({ testTimeout: 15_000 });

const house = { entities: applianceHouse.entities, devices: applianceHouse.devices, states: applianceHouse.states };

type Store = ReturnType<typeof useApplianceSettings>;

/** A store that keeps what is saved, as the real one does after Home Assistant took it. */
function fakeStore(initial: Partial<ApplianceSettings> = {}, result: ApplianceSaveResult = 'saved') {
  const saved: ApplianceSettings[] = [];
  let settings: ApplianceSettings = { ...EMPTY_APPLIANCE_SETTINGS, ...initial };
  const store: Store = {
    loaded: true,
    settings,
    hidden: settings.hidden,
    readOnly: false,
    saveFailed: false,
    setHidden: vi.fn(async () => true),
    save: vi.fn(async (change: ApplianceSettingsChange) => {
      if (result !== 'saved') return result;
      settings = change(settings);
      saved.push(settings);
      return 'saved';
    }),
  };
  return { store, saved, current: () => ({ ...store, settings }) };
}

function renderEditor(profileId: string, fake = fakeStore(), copyOf?: string) {
  const onBack = vi.fn();
  const onOpen = vi.fn();
  const view = render(<ProfileEditorPage profileId={profileId} copyOf={copyOf} house={house} store={fake.store} onBack={onBack} onOpen={onOpen} />, { wrapper: I18nProvider });
  const rerender = () => view.rerender(<ProfileEditorPage profileId={profileId} copyOf={copyOf} house={house} store={fake.current()} onBack={onBack} onOpen={onOpen} />);
  return { ...fake, onBack, onOpen, rerender };
}

describe('the profile editor', () => {
  it('shows which devices of the house the profile recognises, and why', () => {
    renderEditor('fridge');
    expect(screen.getByRole('heading', { level: 1, name: 'Fridge' })).toBeTruthy();
    expect(screen.getByText(/1 device fits out of/)).toBeTruthy();
    const matches = screen.getByText(/1 device fits out of/).closest('.cx-pe-matches') as HTMLElement;
    expect(within(matches).getByText('Refrigerator')).toBeTruthy();
    expect(within(matches).getByText('gets this kind')).toBeTruthy();
  });

  it('saves only what was changed in a built-in profile, after Save is pressed', async () => {
    const { store, saved, rerender } = renderEditor('fridge');
    expect(screen.getByText('Everything is saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thermometer' }));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(store.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.profiles).toEqual({ fridge: { icon: 'thermometer', basedOn: builtInVersion('fridge') } });
    rerender();
    expect(screen.getByText('Everything is saved')).toBeTruthy();
    // The changed part can go back to the original by itself.
    fireEvent.click(screen.getByRole('button', { name: 'Original' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1]!.profiles).toEqual({});
  });

  it('takes a change back and makes it again', () => {
    renderEditor('fridge');
    const undo = screen.getByRole('button', { name: 'Undo the last change' }) as HTMLButtonElement;
    const redo = screen.getByRole('button', { name: 'Redo the change' }) as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Thermometer' }));
    expect(screen.getByRole('button', { name: 'Thermometer' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(undo);
    expect(screen.getByRole('button', { name: 'Fridge' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Everything is saved')).toBeTruthy();
    fireEvent.click(redo);
    expect(screen.getByRole('button', { name: 'Thermometer' }).getAttribute('aria-pressed')).toBe('true');
    expect(redo.disabled).toBe(true);
  });

  it('says so when Casa UI changed the kind under the household changes, and takes note when told', async () => {
    const { saved } = renderEditor('fridge', fakeStore({ profiles: { fridge: { icon: 'zap', basedOn: '00000000' } } }));
    expect(screen.getByText(/Casa UI has updated this kind since you changed it/).textContent).toContain('(Name and icon)');
    expect(screen.getByText('Everything is saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my changes' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.profiles.fridge).toEqual({ icon: 'zap', basedOn: builtInVersion('fridge') });
  });

  it('says what a save would move, before saving', () => {
    renderEditor('fridge');
    // With other words to look for, the fridge of the house is no longer one.
    fireEvent.change(screen.getByLabelText('Words (any of them)'), { target: { value: 'icebox' } });
    const moves = screen.getByText(/Saving changes the kind of/).closest('.cx-pe-moves') as HTMLElement;
    expect(within(moves).getByRole('listitem').textContent).toMatch(/^Refrigerator: from “Fridge” to “/);
  });

  it('does not save a draft with a mistake, and says which', async () => {
    const { store } = renderEditor('fridge');
    fireEvent.change(screen.getByLabelText('Words (any of them)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Fix these before saving:')).toBeTruthy();
    expect(store.save).not.toHaveBeenCalled();
  });

  it('asks before leaving with unsaved changes', () => {
    const { onBack } = renderEditor('fridge');
    fireEvent.click(screen.getByRole('button', { name: 'Thermometer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kinds of appliance' }));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText('You have unsaved changes. Leave without saving?')).toBeTruthy();
  });

  it('keeps the draft and offers a choice when someone else changed the same profile', async () => {
    renderEditor('fridge', fakeStore({}, 'conflict'));
    fireEvent.click(screen.getByRole('button', { name: 'Thermometer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone else changed this kind/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save my version' })).toBeTruthy();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('starts a new kind as a copy, saved whole under its own id', async () => {
    const { saved, onOpen } = renderEditor(NEW_PROFILE, fakeStore(), 'plug');
    expect(screen.getByRole('heading', { level: 1, name: 'Smart plug (copy)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.profiles.smart_plug_copy).toMatchObject({ name: { text: { en: 'Smart plug (copy)' } }, status: 'plug', blocks: [{ type: 'plug' }] });
    expect(onOpen).toHaveBeenCalledWith('smart_plug_copy');
  });
});

describe('the list of kinds', () => {
  it('lists every kind with what it is and how many devices it has now', () => {
    const { store } = fakeStore({ profiles: { fridge: { icon: 'zap' }, fan: { disabled: true } } });
    render(<ProfilesListPage house={house} store={store} onBack={() => undefined} onOpen={() => undefined} onCopy={() => undefined} />, { wrapper: I18nProvider });
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    expect(row('Fridge').textContent).toContain('Changed · 1 device now');
    expect(row('Fan').textContent).toContain('Switched off · no device now');
    expect(row('Smart plug').textContent).toContain('From Casa UI · 4 devices now');
  });
});

describe('the line under the name of a kind, in the editor', () => {
  // The section is found before it is changed: its name then gets "Changed".
  const cardSection = () => screen.getByRole('region', { name: 'The card on the list' });
  const firstCard = (section: HTMLElement) => within(section).getAllByTestId('status-preview')[0]!.textContent;

  it("starts from Casa UI's line, leaves a part out, shows the cards it makes, and saves it as the household's", { timeout: 15_000 }, async () => {
    const { saved } = renderEditor('climate');
    const section = cardSection();
    expect(firstCard(section)).toMatch(/fan Medium low · in the room 24°/);
    expect(firstCard(section)).toContain('25°');

    fireEvent.click(within(section).getByRole('button', { name: 'Remove part 2' }));
    expect(firstCard(section)).not.toMatch(/fan/);
    expect(within(section).getByRole('option', { name: 'Your own line', selected: true })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.profiles.climate).toMatchObject({
      status: { parts: [{ show: 'text' }, { attributes: ['current_temperature'], show: 'number' }], value: { attributes: ['temperature'] } },
    });
  });

  it("shows Casa UI's words with {} where the value goes, and takes the household's own", () => {
    renderEditor('climate');
    const section = cardSection();
    fireEvent.click(within(section).getByRole('button', { name: 'Edit part 3' }));
    const words = within(section).getByLabelText('Words around it') as HTMLInputElement;
    expect(words.value).toBe('in the room {}');
    fireEvent.change(words, { target: { value: 'Room: {} now' } });
    expect(firstCard(section)).toMatch(/Room: 24° now/);
  });
});

describe('the consumables of a kind, in the editor', () => {
  it('adds one kept by time, says where it stands on a device, and saves it', { timeout: 15_000 }, async () => {
    const { saved } = renderEditor('humidifier');
    const section = screen.getByRole('region', { name: 'Consumables' });
    fireEvent.click(within(section).getByRole('button', { name: 'Add a consumable' }));
    fireEvent.change(within(section).getByLabelText('Name'), { target: { value: 'Filter' } });
    fireEvent.change(within(section).getByLabelText('Every'), { target: { value: '6' } });
    expect(within(section).getByText('On LV600S, now: Not known when it was last replaced')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.profiles.humidifier).toMatchObject({
      consumables: [{ id: expect.stringMatching(/^c[a-z0-9]+$/), label: { text: { en: 'Filter' } }, icon: 'wind', every: { amount: 6, unit: 'months' } }],
    });
  });

  it('does not save one without a name', async () => {
    const { store } = renderEditor('humidifier');
    const section = screen.getByRole('region', { name: 'Consumables' });
    fireEvent.click(within(section).getByRole('button', { name: 'Add a consumable' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('A consumable has no name.')).toBeTruthy();
    expect(store.save).not.toHaveBeenCalled();
  });
});

describe('the actions of a kind in the editor', () => {
  // The whole editor is drawn and walked through: more than the default 5 s
  // when the machine is busy with the rest of the suite.
  it('adds one on a part of the appliance, checks it with Home Assistant, and saves it', { timeout: 15_000 }, async () => {
    const fake = fakeStore();
    const services = { number: { set_value: { fields: { value: { required: true, selector: { text: {} } } } } } };
    render(
      <HaApiProvider connected callApi={vi.fn() as unknown as DashboardHaApiCaller} services={services}>
        <ProfileEditorPage profileId="feeder" house={house} store={fake.store} onBack={vi.fn()} onOpen={vi.fn()} />
      </HaApiProvider>,
      { wrapper: I18nProvider },
    );
    const section = screen.getByRole('region', { name: 'Actions' });
    fireEvent.click(within(section).getByRole('button', { name: 'Add an action' }));
    fireEvent.change(within(section).getByLabelText('Label'), { target: { value: 'Double portion' } });
    expect(within(section).getByText('“value” needs a value.')).toBeTruthy();
    fireEvent.change(within(section).getByLabelText('value *'), { target: { value: '2' } });
    expect(within(section).getByText('Checked with Home Assistant’s services.')).toBeTruthy();
    expect(within(section).getByText(/number\.set_value\s+value: 2\s+entity_id: number\.cat_feeder_feed/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.saved).toHaveLength(1));
    expect(fake.saved[0]!.profiles.feeder).toMatchObject({
      actions: [{ id: 'a1', label: { text: { en: 'Double portion' } }, icon: 'zap', target: { slot: 'primary' }, service: 'set_value', data: { value: 2 } }],
    });
  });
});
