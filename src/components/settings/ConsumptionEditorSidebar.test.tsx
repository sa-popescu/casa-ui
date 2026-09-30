// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { ConsumptionEntityConfig } from '../../hooks/useConsumptionConfig';
import { ConsumptionEditorSidebar } from './ConsumptionEditorSidebar';

const renderIn = (locale: string, node: ReactElement) => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  return render(node, { wrapper: I18nProvider });
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

const config: ConsumptionEntityConfig = {
  buildingAccountEntityId: 'sensor.date_client',
  buildingMeterIndexEntityId: '',
  buildingPaymentsEntityId: '',
  appliances: [
    { id: 'fridge', label: 'Frigider', powerEntityId: 'sensor.fridge_power', todayEnergyEntityId: '', monthEnergyEntityId: '' },
  ],
};

function props(overrides: Partial<ComponentProps<typeof ConsumptionEditorSidebar>> = {}) {
  return {
    selectedCardId: 'building' as const,
    onSelectCard: vi.fn(),
    config,
    haEntityIds: ['sensor.date_client', 'sensor.fridge_power', 'light.hall'],
    haConnected: true,
    onUpdateConfigField: vi.fn(),
    onUpdateApplianceField: vi.fn(),
    onAddAppliance: vi.fn(),
    onRemoveAppliance: vi.fn(),
    onResetConfig: vi.fn(),
    ...overrides,
  };
}

describe('ConsumptionEditorSidebar', () => {
  it('opens as a compact sheet on phones, closed by its button and by Escape', () => {
    const onClose = vi.fn();
    renderIn('en', <ConsumptionEditorSidebar {...props({ variant: 'sheet', onClose })} />);

    const sheet = screen.getByRole('dialog', { name: 'Consumption details' });
    expect(sheet.className).toContain('cx-sheet');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close consumption configuration' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('labels every field and edits the building account', () => {
    const onUpdateConfigField = vi.fn();
    renderIn('en', <ConsumptionEditorSidebar {...props({ variant: 'sheet', onClose: vi.fn(), onUpdateConfigField })} />);

    const account = screen.getByRole('combobox', { name: 'e-bloc account entity' });
    expect((account as HTMLInputElement).value).toBe('sensor.date_client');
    expect(screen.getByRole('combobox', { name: 'Meter index entity' })).not.toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Payments and receipts entity' }), {
      target: { value: 'sensor.plati' },
    });
    expect(onUpdateConfigField).toHaveBeenLastCalledWith('buildingPaymentsEntityId', 'sensor.plati');
  });

  it('switches between the building account and the appliances with a segmented control', () => {
    const onSelectCard = vi.fn();
    renderIn('ro', <ConsumptionEditorSidebar {...props({ variant: 'sheet', onClose: vi.fn(), onSelectCard })} />);

    const choice = screen.getByRole('radiogroup', { name: 'Ce configurezi' });
    fireEvent.click(within(choice).getByRole('radio', { name: 'Consumatori' }));
    expect(onSelectCard).toHaveBeenCalledWith('appliances');
  });

  it('adds, renames and removes appliances', () => {
    const onAddAppliance = vi.fn();
    const onRemoveAppliance = vi.fn();
    const onUpdateApplianceField = vi.fn();
    renderIn(
      'en',
      <ConsumptionEditorSidebar
        {...props({ selectedCardId: 'appliances', onAddAppliance, onRemoveAppliance, onUpdateApplianceField })}
      />,
    );

    const appliance = screen.getByRole('region', { name: 'Appliance 1' });
    fireEvent.change(within(appliance).getByRole('textbox', { name: 'Displayed name' }), { target: { value: 'Fridge' } });
    expect(onUpdateApplianceField).toHaveBeenLastCalledWith('fridge', 'label', 'Fridge');
    expect(within(appliance).getByRole('combobox', { name: 'Power entity' })).not.toBeNull();

    fireEvent.click(within(appliance).getByRole('button', { name: 'Remove appliance' }));
    expect(onRemoveAppliance).toHaveBeenCalledWith('fridge');
    fireEvent.click(screen.getByRole('button', { name: 'Add appliance' }));
    expect(onAddAppliance).toHaveBeenCalled();
  });

  it('sits beside the page on wider screens as a panel, not a dialog', () => {
    const onResetConfig = vi.fn();
    renderIn('en', <ConsumptionEditorSidebar {...props({ onResetConfig })} />);

    expect(screen.queryByRole('dialog')).toBeNull();
    const panel = screen.getByRole('complementary', { name: 'Consumption details' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Reset' }));
    expect(onResetConfig).toHaveBeenCalled();
    expect(within(panel).getByText('Home Assistant suggestions available.')).not.toBeNull();
  });
});
