import { cleanup, fireEvent, render as renderTestingLibrary, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import SettingsHomeAssistantSection from './SettingsHomeAssistantSection';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });
beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'it'));
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

const baseProps = {
  appearance: 'dark' as const,
  haUrl: 'https://home.example.test',
  onUrlChange: vi.fn(),
  haToken: 'secret-token',
  onTokenChange: vi.fn(),
  haRememberToken: false,
  onRememberTokenChange: vi.fn(),
  haStatus: 'disconnected' as const,
  haError: null,
  onConnect: vi.fn(),
  onDisconnect: vi.fn(),
  onStartOAuth: vi.fn(async () => undefined),
  isOAuthBusy: false,
};

describe('SettingsHomeAssistantSection', () => {
  it('keeps connection values controlled by its parent', () => {
    const onUrlChange = vi.fn();
    const onTokenChange = vi.fn();
    const onConnect = vi.fn();

    render(
      <SettingsHomeAssistantSection
        {...baseProps}
        onUrlChange={onUrlChange}
        onTokenChange={onTokenChange}
        onConnect={onConnect}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText('http://homeassistant.local:8123'), {
      target: { value: 'https://casa.example.test' },
    });
    fireEvent.change(screen.getByDisplayValue('secret-token'), {
      target: { value: 'next-token' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connetti' }));

    expect(onUrlChange).toHaveBeenCalledWith('https://casa.example.test');
    expect(onTokenChange).toHaveBeenCalledWith('next-token');
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('does not put a remembered token back into the input', () => {
    const onTokenChange = vi.fn();
    const onRememberTokenChange = vi.fn();

    render(
      <SettingsHomeAssistantSection
        {...baseProps}
        haRememberToken
        onTokenChange={onTokenChange}
        onRememberTokenChange={onRememberTokenChange}
      />,
    );

    const tokenInput = screen.getByPlaceholderText('Token salvato su questo dispositivo');
    expect(tokenInput.getAttribute('value')).toBe('');
    expect(screen.getByText('Salvato')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancella' }));
    expect(onTokenChange).toHaveBeenCalledWith('');
    expect(onRememberTokenChange).toHaveBeenCalledWith(false);
  });

  it('shows only the status in words and a reconnect button inside the Home Assistant panel', () => {
    const onConnect = vi.fn();
    render(
      <SettingsHomeAssistantSection
        {...baseProps}
        haManagedByParent
        haStatus="reauth_required"
        onConnect={onConnect}
      />,
    );

    // No address, token, remember or clear control: the panel owns the session.
    expect(screen.queryByPlaceholderText('http://homeassistant.local:8123')).toBeNull();
    expect(screen.queryByDisplayValue('secret-token')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancella' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Accedi con OAuth' })).toBeNull();
    // The status reads as words, never as the raw code.
    expect(screen.queryByText(/reauth_required/)).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Home Assistant chiede di accedere di nuovo/);

    fireEvent.click(screen.getByRole('button', { name: 'Riconnetti' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('explains a refused address by its reason, in the chosen language', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    const { rerender } = render(
      <SettingsHomeAssistantSection {...baseProps} haUrl="ftp://home.example.test" />,
    );
    expect(screen.getByText('Sunt permise doar adresele http și https.')).toBeTruthy();

    // It used to match Italian phrases, so every other language fell through
    // to the HTTPS message whatever the reason.
    rerender(<SettingsHomeAssistantSection {...baseProps} haUrl="https://user:pass@home.example.test" />);
    expect(screen.queryByText('Gazdele publice necesită HTTPS.')).toBeNull();

    rerender(<SettingsHomeAssistantSection {...baseProps} haUrl="http://home.example.test" />);
    expect(screen.getByText('Gazdele publice necesită HTTPS.')).toBeTruthy();
  });

  it('shows a connection error in every language, not only in Italian', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <SettingsHomeAssistantSection
        {...baseProps}
        haStatus="error"
        haError="Home Assistant refused the token."
      />,
    );

    expect(screen.getByText('Home Assistant refused the token.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/The connection to Home Assistant failed/);
  });

  it('reports an OAuth failure without changing the connection authority', async () => {
    const onStartOAuth = vi.fn(async () => {
      throw new Error('OAuth non disponibile');
    });

    render(
      <SettingsHomeAssistantSection {...baseProps} onStartOAuth={onStartOAuth} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accedi con OAuth' }));

    expect(await screen.findByText('OAuth non disponibile')).toBeTruthy();
    expect(onStartOAuth).toHaveBeenCalledTimes(1);
  });

  it('offers no sign-in inside a frame, only the pasted token', () => {
    // A frame whose parent page is not Home Assistant's panel: the full form
    // is shown, and Casa UI starts no sign-in from inside a frame.
    const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    try {
      render(<SettingsHomeAssistantSection {...baseProps} />);

      expect(screen.queryByRole('button', { name: 'Accedi con OAuth' })).toBeNull();
      expect(screen.queryByText(/L’accesso con OAuth è consigliato/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Connetti' })).toBeTruthy();
      expect(screen.getByDisplayValue('secret-token')).toBeTruthy();
    } finally {
      if (originalParent) Object.defineProperty(window, 'parent', originalParent);
    }
  });

  it('recommends the sign-in on a page of its own', () => {
    render(<SettingsHomeAssistantSection {...baseProps} />);

    expect(screen.getByRole('button', { name: 'Accedi con OAuth' })).toBeTruthy();
    expect(screen.getByText(/L’accesso con OAuth è consigliato/)).toBeTruthy();
  });
});
