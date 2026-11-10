import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { applianceAreas, applianceHouse } from './applianceHouse.fixture';
import { discoverAppliances } from './applianceModel';
import { AppliancePage } from './AppliancePage';
import { AppliancesTab } from './AppliancesTab';

/**
 * Pins the appliance list and every appliance page of the test house exactly
 * as they are drawn, so moving the appliance kinds into profiles (data) shows
 * up here if it changes anything on screen. A change meant to be visible
 * updates these snapshots on purpose (vitest -u), in its own commit.
 */

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(cleanup);

const { states } = applianceHouse;
const appliances = discoverAppliances(applianceHouse);
const run = vi.fn(async () => true);
// The litter box's visit history stays "loading": its dates would follow the
// test machine's time zone.
const callApi = vi.fn(() => new Promise<never>(() => undefined));

// React's generated ids depend on how many came before; they say nothing about the page.
const html = (container: HTMLElement) => container.innerHTML.replace(/«[^»]*»|:r[0-9a-z]+:/g, '«id»');

describe('the appliances of the test house, as drawn', () => {
  it('finds the same appliances, each with the same main entity', () => {
    expect(
      appliances.map((appliance) => ({
        id: appliance.id,
        kind: appliance.profile.id,
        primary: appliance.primaryEntityId,
        entities: appliance.entities.map((entry) => entry.entityId),
      })),
    ).toMatchSnapshot();
  });

  it('draws the list the same way', () => {
    const { container } = render(
      <AppliancesTab
        appliances={appliances}
        hiddenAppliances={[]}
        areas={applianceAreas}
        states={states}
        run={run}
        isAdmin
        onOpen={() => undefined}
        onShow={() => undefined}
      />,
      { wrapper: I18nProvider },
    );
    expect(html(container)).toMatchSnapshot();
  });

  it.each(appliances.map((appliance) => [appliance.id, appliance] as const))('draws the page of "%s" the same way', (_id, appliance) => {
    const { container } = render(
      <AppliancePage
        appliance={appliance}
        areaName="Living room"
        states={states}
        run={run}
        callApi={callApi}
        isAdmin
        hidden={false}
        onBack={() => undefined}
        onSetHidden={() => undefined}
        onOpenChannels={appliance.profile.id === 'tv' ? () => undefined : undefined}
      />,
      { wrapper: I18nProvider },
    );
    expect(html(container)).toMatchSnapshot();
  });
});
