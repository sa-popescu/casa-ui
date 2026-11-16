// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSecurityAuditEvents } from '../../../services/securityAuth';
import type { DeviceAuth } from '../securityTypes';
import { useDeviceConfirmationSetup } from './useDeviceConfirmationSetup';

// A device that can make a passkey and answers the prompt as told.
function deviceThatConfirms(confirms: boolean) {
  return {
    isBiometricAvailable: vi.fn(async () => true),
    isEnrolled: false,
    verifyOrEnroll: vi.fn(async () => confirms),
  } as unknown as DeviceAuth;
}

async function setUpPasskey(deviceAuth: DeviceAuth, selectedAlarmEntityId: string | undefined) {
  const { result } = renderHook(() =>
    useDeviceConfirmationSetup({
      deviceAuth,
      effectiveSecurityEditMode: true,
      canManageSecurity: true,
      selectedAlarmEntityId,
    }),
  );
  await waitFor(() => expect(result.current.biometricAvailabilityResolved).toBe(true));
  await act(async () => result.current.enrollBiometric());
  return result;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('the passkey setup in the Security settings and the audit log', () => {
  it('names the Security page in the log when no alarm panel is chosen', async () => {
    const deviceAuth = deviceThatConfirms(true);

    await setUpPasskey(deviceAuth, undefined);

    expect(deviceAuth.verifyOrEnroll).toHaveBeenCalledWith('Security page setup');
    const [event] = readSecurityAuditEvents();
    expect(event).toMatchObject({
      tone: 'success',
      message: 'Device passkey created from the Security page.',
      context: 'Security',
    });
  });

  it('names the alarm panel in the log when one is chosen', async () => {
    await setUpPasskey(deviceThatConfirms(false), 'alarm_control_panel.home');

    const [event] = readSecurityAuditEvents();
    expect(event).toMatchObject({ tone: 'warning', context: 'alarm_control_panel.home' });
  });
});
