import { cleanup, fireEvent, render as renderTestingLibrary, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { DEFAULT_HOME_ATTENTION_PREFERENCES } from '../homeAttention/homeAttentionPreferences';
import SettingsAttentionSection from './SettingsAttentionSection';
import { at } from '../../test/must';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });
beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'it'));
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

describe('SettingsAttentionSection', () => {
  it('updates a category without changing unrelated preferences', () => {
    const onChange = vi.fn();
    render(
      <SettingsAttentionSection
        preferences={DEFAULT_HOME_ATTENTION_PREFERENCES}
        onChange={onChange}
        onReset={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('switch', { name: 'Mostra batterie basse' }),
    );
    const updater = at(onChange.mock.calls, 0)[0];
    expect(updater(DEFAULT_HOME_ATTENTION_PREFERENCES)).toEqual({
      ...DEFAULT_HOME_ATTENTION_PREFERENCES,
      categories: {
        ...DEFAULT_HOME_ATTENTION_PREFERENCES.categories,
        battery: false,
      },
    });
  });

  it('explains that hiding safety does not disable Home Assistant', () => {
    render(
      <SettingsAttentionSection
        preferences={{
          ...DEFAULT_HOME_ATTENTION_PREFERENCES,
          categories: {
            ...DEFAULT_HOME_ATTENTION_PREFERENCES.categories,
            safety: false,
          },
        }}
        onChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );

    expect(screen.getByRole('status').textContent).toMatch(
      /Home Assistant continuano comunque a funzionare/i,
    );
  });

  it('lets an administrator restore temporarily hidden alerts', () => {
    const onClearSuppressions = vi.fn();
    render(
      <SettingsAttentionSection
        preferences={DEFAULT_HOME_ATTENTION_PREFERENCES}
        onChange={vi.fn()}
        onReset={vi.fn()}
        suppressedCount={2}
        onClearSuppressions={onClearSuppressions}
      />,
    );

    expect(screen.getByText('2 avvisi sono nascosti.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mostra di nuovo' }));
    // Every hidden alert comes back for the whole household, so it asks first.
    expect(onClearSuppressions).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Mostrare di nuovo tutti gli avvisi nascosti?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mostra tutti' }));
    expect(onClearSuppressions).toHaveBeenCalledTimes(1);
  });

  it('asks before restoring the recommended preferences, and cancelling changes nothing', () => {
    const onReset = vi.fn();
    render(
      <SettingsAttentionSection
        preferences={DEFAULT_HOME_ATTENTION_PREFERENCES}
        onChange={vi.fn()}
        onReset={onReset}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ripristina consigliate' }));
    const dialog = screen.getByRole('dialog', { name: 'Ripristinare le impostazioni consigliate?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annulla' }));
    expect(onReset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Ripristina consigliate' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Ripristinare le impostazioni consigliate?' })).getByRole(
        'button',
        { name: 'Ripristina' },
      ),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('says the preferences belong to the household and lets a member only look', () => {
    const onChange = vi.fn();
    render(
      <SettingsAttentionSection
        preferences={DEFAULT_HOME_ATTENTION_PREFERENCES}
        onChange={onChange}
        onReset={vi.fn()}
        readOnly
        suppressedCount={1}
        onClearSuppressions={vi.fn()}
      />,
    );

    expect(screen.getByText(/valgono per tutta la casa.*sola lettura/)).toBeTruthy();
    const toggle = screen.getByRole('switch', { name: 'Mostra batterie basse' });
    expect(toggle).toHaveProperty('disabled', true);
    fireEvent.click(toggle);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Ripristina consigliate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mostra di nuovo' })).toBeNull();
  });
});
