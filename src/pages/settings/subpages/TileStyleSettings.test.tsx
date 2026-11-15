import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { readLookPreferences } from '../../../services/lookPreferences';
import { TileStyleSettings } from './TileStyleSettings';

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('TileStyleSettings', () => {
  it('outlines tiles that are on by default, and fills them when asked', () => {
    render(<I18nProvider><TileStyleSettings /></I18nProvider>);
    expect(screen.getByRole('radio', { name: 'Outlined' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Filled' }));
    expect(readLookPreferences().activeTiles).toBe('filled');
  });
});
