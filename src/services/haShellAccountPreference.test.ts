import { describe, expect, it } from 'vitest';
import {
  buildCasaUiShellReadMessage,
  buildCasaUiShellWriteMessage,
  CASA_UI_SHELL_USER_DATA_KEY,
  readHideSidebarFromShellResponse,
  resolveAccountSidebarMode,
} from './haShellPreferences';

describe('account sidebar preference messages', () => {
  it('reads and writes one boolean under the key Casa UI owns', () => {
    expect(CASA_UI_SHELL_USER_DATA_KEY).toBe('casaui_shell');
    expect(buildCasaUiShellReadMessage()).toEqual({ type: 'frontend/get_user_data', key: 'casaui_shell' });
    expect(buildCasaUiShellWriteMessage(true)).toEqual({
      type: 'frontend/set_user_data',
      key: 'casaui_shell',
      value: { hide_sidebar: true },
    });
  });

  it('reads the stored choice out of the get_user_data envelope', () => {
    expect(readHideSidebarFromShellResponse({ value: { hide_sidebar: true } })).toBe(true);
    expect(readHideSidebarFromShellResponse({ value: { hide_sidebar: false } })).toBe(false);
  });

  it('treats a user who never chose, or a malformed value, as no preference', () => {
    expect(readHideSidebarFromShellResponse({ value: null })).toBeNull();
    expect(readHideSidebarFromShellResponse(null)).toBeNull();
    expect(readHideSidebarFromShellResponse({ value: { hide_sidebar: 'yes' } })).toBeNull();
  });
});

describe('resolveAccountSidebarMode', () => {
  it('hides the sidebar on a device that still shows it', () => {
    expect(resolveAccountSidebarMode({ accountHidden: true, currentMode: 'docked', rememberedMode: null })).toBe(
      'always_hidden',
    );
  });

  it('leaves a device that already hides it alone', () => {
    expect(
      resolveAccountSidebarMode({ accountHidden: true, currentMode: 'always_hidden', rememberedMode: 'docked' }),
    ).toBeNull();
  });

  it('restores the mode Casa UI noted when the account shows the sidebar again', () => {
    expect(
      resolveAccountSidebarMode({ accountHidden: false, currentMode: 'always_hidden', rememberedMode: 'auto' }),
    ).toBe('auto');
  });

  it('does not undo a sidebar hidden through the Home Assistant profile page', () => {
    expect(
      resolveAccountSidebarMode({ accountHidden: false, currentMode: 'always_hidden', rememberedMode: null }),
    ).toBeNull();
  });

  it('changes nothing when the account has no preference', () => {
    expect(resolveAccountSidebarMode({ accountHidden: null, currentMode: 'docked', rememberedMode: null })).toBeNull();
  });
});
