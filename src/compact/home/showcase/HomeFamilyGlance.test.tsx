// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HaDataProvider } from '../../../context/HaDataContext';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { createHaEntityStore } from '../../../services/haEntityStore';
import { createHaRegistryService } from '../../../services/haRegistryService';
import type { HaEntityStateMap } from '../../../types/ha';
import { HomeFamilyGlance } from './HomeFamilyGlance';

const birthday = {
  date: '2026-10-29',
  days_until: 0,
  kind: 'birthday',
  title: 'Ana Ionescu',
  text: 'Ana Ionescu împlinește 30 de ani',
  persons: ['Ana Ionescu'],
  years: 30,
};
const nameday = {
  date: '2026-10-29',
  days_until: 0,
  kind: 'nameday',
  title: 'Mihai Popa',
  text: 'Mihai Popa: ziua numelui',
  persons: ['Mihai Popa'],
  years: null,
};
const wedding = {
  date: '2026-11-03',
  days_until: 5,
  kind: 'wedding_anniversary',
  title: 'Ana și Dan',
  text: 'Ana și Dan: 10 ani de căsnicie',
  persons: ['Ana Ionescu', 'Dan Ionescu'],
  years: 10,
};

function renderGlance(states: HaEntityStateMap) {
  const store = createHaEntityStore(states);
  return render(
    <I18nProvider>
      <HaDataProvider store={store} registries={createHaRegistryService()}>
        <HomeFamilyGlance />
      </HaDataProvider>
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

describe('HomeFamilyGlance', () => {
  it('draws nothing without the family sensor', () => {
    const { container } = renderGlance({ 'light.lamp': { state: 'on' } });
    expect(container.innerHTML).toBe('');
  });

  it('shows today’s first event with how many more, and lists everything in a sheet', () => {
    renderGlance({
      'sensor.familia_azi': {
        state: '2',
        rawAttributes: {
          date: '2026-10-29',
          today: [birthday, nameday],
          today_text: `${birthday.text} | ${nameday.text}`,
          upcoming: [birthday, nameday, wedding],
          next: birthday,
        },
      },
    });
    const card = screen.getByRole('button', { name: 'Family today: Ana Ionescu împlinește 30 de ani, and 1 more. See all occasions' });
    expect(card.textContent).toContain('Family today');
    expect(card.textContent).toContain('Ana Ionescu împlinește 30 de ani');
    expect(card.textContent).toContain('and 1 more');

    fireEvent.click(card);
    const sheet = screen.getByRole('dialog', { name: 'Family occasions' });
    const today = within(sheet).getByRole('region', { name: 'Today' });
    expect(within(today).getAllByRole('listitem').map((item) => item.textContent)).toEqual([birthday.text, nameday.text]);
    const upcoming = within(sheet).getByRole('region', { name: 'Coming up' });
    const rows = within(upcoming).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain(wedding.text);
    expect(rows[0]?.textContent).toContain('in 5 days');
    expect(rows[0]?.textContent).toContain('November 3');
  });

  it('shows the next event and how far it is when nothing is today', () => {
    renderGlance({
      'sensor.familia_azi': {
        state: '0',
        rawAttributes: { date: '2026-10-29', today: [], today_text: '', upcoming: [wedding], next: wedding },
      },
    });
    const card = screen.getByRole('button');
    expect(card.textContent).toContain(wedding.text);
    expect(card.textContent).toContain('in 5 days');

    fireEvent.click(card);
    const sheet = screen.getByRole('dialog', { name: 'Family occasions' });
    expect(within(sheet).getByRole('region', { name: 'Today' }).textContent).toContain('Nothing today');
  });

  it('says that nothing is coming in a quiet month', () => {
    renderGlance({
      'sensor.familia_azi': { state: '0', rawAttributes: { date: '2026-10-29', today: [], today_text: '', upcoming: [], next: null } },
    });
    expect(screen.getByRole('button').textContent).toContain('Nothing in the next 30 days');
  });

  it('still shows today from the snapshot’s text when the lists are gone', () => {
    renderGlance({
      'sensor.familia_azi': { state: '1', rawAttributes: { friendly_name: 'Familia azi', today_text: birthday.text } },
    });
    const card = screen.getByRole('button');
    expect(card.textContent).toContain(birthday.text);
    fireEvent.click(card);
    const sheet = screen.getByRole('dialog', { name: 'Family occasions' });
    // Without the list of what comes next the sheet does not pretend to know it.
    expect(within(sheet).queryByRole('region', { name: 'Coming up' })).toBeNull();
  });
});
