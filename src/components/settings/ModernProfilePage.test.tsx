import { cleanup, fireEvent, render as renderTestingLibrary, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import ModernProfilePage from './ModernProfilePage';
import { at } from '../../test/must';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'it');
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

const baseProps = {
  isOpen: true,
  onClose: vi.fn(),
  currentUserId: 'user-1',
  userAvatarAlt: 'Elena',
  userEmail: 'elena@example.com',
  userRoleLabel: 'Owner',
  userOwnedDeviceCount: 2,
  houseMembers: [
    {
      id: 'person.elena',
      name: 'Elena',
      userId: 'user-1',
      isCurrent: true,
    },
  ],
  movementTimeline: [
    {
      id: 'movement-1',
      title: 'Casa',
      subtitle: 'Presenza rilevata',
      timestampLabel: '14:20',
      timestampMs: 1,
      isCurrent: true,
    },
  ],
  movementPoints: [],
  movementUpdatedLabel: 'Aggiornato alle 14:20',
  haStatus: 'connected' as const,
  appearanceMode: 'auto' as const,
  background: 'neutral' as const,
  onBackgroundChange: vi.fn(),
};

describe('ModernProfilePage', () => {
  it('keeps the overview focused on the current person', () => {
    render(<ModernProfilePage {...baseProps} />);

    expect(screen.getByRole('heading', { name: 'Profilo', level: 1 })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Informazioni personali/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Attività e spostamenti/ })).toBeTruthy();
    // Theme and language are chosen in Settings; the profile shows them and links there.
    expect(screen.queryByRole('radiogroup', { name: 'Tema del dispositivo' })).toBeNull();
    expect(screen.getByRole('button', { name: /Aspetto/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Temi colorati/ })).toBeTruthy();
    expect(screen.queryByText('Persone/Membri')).toBeNull();
  });

  it('drills into personal activity and returns to the overview', () => {
    render(<ModernProfilePage {...baseProps} />);

    fireEvent.click(screen.getByRole('button', { name: /Attività e spostamenti/ }));
    expect(screen.getByRole('heading', { name: 'Attività e spostamenti' })).toBeTruthy();
    expect(screen.getByText('Cronologia recente')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Indietro' }));
    expect(screen.getByRole('heading', { name: 'Profilo', level: 1 })).toBeTruthy();
  });

  it('links the theme and language to their Settings pages and keeps the background themes', () => {
    const onNavigate = vi.fn();
    const onBackgroundChange = vi.fn();
    render(
      <ModernProfilePage
        {...baseProps}
        appearanceMode="dark"
        onNavigate={onNavigate}
        onBackgroundChange={onBackgroundChange}
      />,
    );

    const appearance = screen.getByRole('button', { name: /Aspetto/ });
    expect(appearance.textContent).toContain('Scuro');
    fireEvent.click(appearance);
    expect(onNavigate).toHaveBeenCalledWith('/settings/appearance');

    fireEvent.click(screen.getByRole('button', { name: /Lingua/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/language');

    fireEvent.click(screen.getByRole('button', { name: /Temi colorati/ }));
    expect(screen.getByRole('heading', { name: 'Temi colorati' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Sunset Amber/ }));
    expect(onBackgroundChange).toHaveBeenCalledWith('sunset-amber');
  });

  it('asks in the app’s own dialog before removing the device confirmation', () => {
    // The passkey of user-1 on this browser, under its id in base64url.
    window.localStorage.setItem(`ha.dashboard.deviceAuth.credentialId.${btoa('user-1').replace(/=+$/, '')}`, 'credential-1');
    const nativeConfirm = vi.spyOn(window, 'confirm');
    // The page's own button, not the one inside a dialog still animating out.
    const pageRemoveButtons = () =>
      screen.queryAllByRole('button', { name: 'Rimuovi' }).filter((button) => !button.closest('[role="dialog"]'));
    try {
      render(<ModernProfilePage {...baseProps} navigationRoute="/profile/security" />);

      fireEvent.click(at(pageRemoveButtons(), 0));
      expect(nativeConfirm).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog', { name: 'Rimuovere la conferma sul dispositivo?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Annulla' }));
      expect(pageRemoveButtons()).toHaveLength(1);

      fireEvent.click(at(pageRemoveButtons(), 0));
      const confirmDialog = screen
        .getAllByRole('dialog', { name: 'Rimuovere la conferma sul dispositivo?' })
        .at(-1)!;
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Rimuovi' }));
      expect(pageRemoveButtons()).toHaveLength(0);
      expect(screen.getByText('Conferma dispositivo rimossa da questo browser.')).toBeTruthy();
    } finally {
      nativeConfirm.mockRestore();
      window.localStorage.clear();
    }
  });

  it('closes the profile when back is pressed from the overview', () => {
    const onClose = vi.fn();
    render(<ModernProfilePage {...baseProps} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Indietro' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('collapses the mobile identity beside the back button while scrolling', () => {
    render(<ModernProfilePage {...baseProps} />);

    const scrollContainer = screen.getByTestId('modern-profile-scroll');
    const collapsingHeader = screen.getByTestId('profile-collapsing-header');
    expect(collapsingHeader.getAttribute('data-collapsed')).toBe('false');

    scrollContainer.scrollTop = 96;
    fireEvent.scroll(scrollContainer);

    expect(collapsingHeader.getAttribute('data-collapsed')).toBe('true');
    expect(collapsingHeader.getAttribute('data-collapse-progress')).toBe('1.00');
    expect(collapsingHeader.textContent).toContain('Elena');
    expect(collapsingHeader.textContent).toContain('elena@example.com');
  });

  it('keeps nested profile navigation addressable by URL', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <ModernProfilePage {...baseProps} navigationRoute="/profile" onNavigate={onNavigate} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Informazioni personali/ }));
    expect(onNavigate).toHaveBeenCalledWith('/profile/personal');

    rerender(
      <ModernProfilePage
        {...baseProps}
        navigationRoute="/profile/devices"
        onNavigate={onNavigate}
      />,
    );
    expect(screen.getByRole('heading', { name: 'I miei dispositivi' })).toBeTruthy();
  });

  it('opens the overview for the retired language address, now a Settings page', () => {
    render(<ModernProfilePage {...baseProps} navigationRoute="/profile/language" />);

    expect(screen.getByRole('heading', { name: 'Profilo', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /English/ })).toBeNull();
  });

  it('opens the support center from the profile overview', () => {
    const onNavigate = vi.fn();
    render(
      <ModernProfilePage {...baseProps} navigationRoute="/profile" onNavigate={onNavigate} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Supporto e feedback/ }));
    expect(onNavigate).toHaveBeenCalledWith('/support');
  });
});
