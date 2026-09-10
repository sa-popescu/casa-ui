import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n/I18nProvider';
import { AppGallery } from './AppGallery';

function renderGallery(locale, route) {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  window.history.replaceState({}, '', route);
  return render(
    <I18nProvider>
      <AppGallery suppressBrowserNavigation navigationRoute={route} />
    </I18nProvider>,
  );
}

describe('App Gallery localization', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => cleanup());

  it('opens the irrigation workspace directly, with no library in front of it', () => {
    renderGallery('en', '/appgallery');
    expect(screen.queryByRole('heading', { name: 'App Library' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'No zone connected yet' })).toBeTruthy();
  });

  it('renders the irrigation workspace in French', () => {
    renderGallery('fr', '/appgallery/irrigation');
    expect(screen.getAllByRole('button', { name: 'Vue d’ensemble' }).length).toBeGreaterThan(0);
    // A home with no zone connected says exactly that, not "stopped".
    expect(screen.getAllByText('Système non configuré').length).toBeGreaterThan(0);
    expect(screen.getByText('Système d’irrigation')).toBeTruthy();
  });
});
