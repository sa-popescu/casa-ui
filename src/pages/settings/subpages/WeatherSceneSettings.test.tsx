import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { readLookPreferences } from '../../../services/lookPreferences';
import { WeatherSceneSettings } from './WeatherSceneSettings';

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('WeatherSceneSettings', () => {
  it('chooses how the weather is drawn on this device', () => {
    render(<I18nProvider><WeatherSceneSettings /></I18nProvider>);
    expect(screen.getByRole('radio', { name: 'Animated' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Still' }));
    expect(readLookPreferences().weatherScene).toBe('still');
    expect(screen.getByRole('radio', { name: 'Still' }).getAttribute('aria-checked')).toBe('true');
  });

  it('switches the drops on the glass, and not while the scene is off', () => {
    render(<I18nProvider><WeatherSceneSettings /></I18nProvider>);
    const glass = screen.getByRole('switch', { name: 'Raindrops on the glass' });
    fireEvent.click(glass);
    expect(readLookPreferences().weatherGlass).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }));
    expect((screen.getByRole('switch', { name: 'Raindrops on the glass' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
