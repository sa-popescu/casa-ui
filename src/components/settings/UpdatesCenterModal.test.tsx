import { cleanup, fireEvent, render as renderTestingLibrary, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { UpdatesCenterModal } from './UpdatesCenterModal';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });
beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

const gree = { entityId: 'update.gree_update', title: 'Gree A/C', available: true, installed: '4.0.18', latest: '5.0.0' };
const baseProps = {
  isOpen: true,
  onClose: vi.fn(),
  updates: [gree],
  isConnected: true,
  isBusy: false,
  canManage: true,
  onSkip: vi.fn(async () => true),
  onUpdateAll: vi.fn(),
};

describe('UpdatesCenterModal', () => {
  it("says why an install failed in Home Assistant's own words", async () => {
    const onInstall = vi.fn(async () => false);
    const { rerender } = render(<UpdatesCenterModal {...baseProps} onInstall={onInstall} />);
    fireEvent.click(screen.getByRole('button', { name: /Gree A\/C/ }));
    const install = await screen.findAllByRole('button');
    fireEvent.click(install.find((button) => button.className.includes('ui-accent-strong'))!);
    await waitFor(() => expect(onInstall).toHaveBeenCalledWith('update.gree_update'));
    rerender(
      <UpdatesCenterModal {...baseProps} onInstall={onInstall} haError="Version 5.0.0 requires Home Assistant 2027.1.0" />,
    );
    expect(await screen.findByText(/requires Home Assistant 2027\.1\.0/)).toBeTruthy();
  });

  it('shows the outcome of Update all inside the window, not on the page it covers', () => {
    render(<UpdatesCenterModal {...baseProps} onInstall={vi.fn(async () => true)} feedback="Updates started." />);
    expect(screen.getByRole('status').textContent).toBe('Updates started.');
  });
});
