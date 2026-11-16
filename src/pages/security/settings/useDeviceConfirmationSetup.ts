/**
 * Device confirmation (a passkey) as the Security settings show it: whether
 * this device can do it, the status line, and creating or checking the passkey.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { appendSecurityAuditEvent } from '../../../services/securityAuth';
import type { DeviceAuth } from '../securityTypes';

export type BiometricMessage = { tone: 'success' | 'warning'; text: string };

export function useDeviceConfirmationSetup({
  deviceAuth,
  effectiveSecurityEditMode,
  canManageSecurity,
  selectedAlarmEntityId,
}: {
  deviceAuth: DeviceAuth;
  effectiveSecurityEditMode: boolean;
  canManageSecurity: boolean;
  selectedAlarmEntityId: string | undefined;
}) {
  const { t } = useI18n();
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricAvailabilityResolved, setBiometricAvailabilityResolved] = useState(false);
  const [biometricStatus, setBiometricStatus] = useState(() => t('security.biometric.checking'));
  const [biometricMessage, setBiometricMessage] = useState<BiometricMessage | null>(null);
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const run = async () => {
      const available = await deviceAuth.isBiometricAvailable();
      setBiometricAvailable(Boolean(available));
      setBiometricStatus(
        available
          ? deviceAuth.isEnrolled
            ? t('security.biometric.enrolled')
            : t('security.biometric.available')
          : t('security.biometric.unsupported'),
      );
      setBiometricAvailabilityResolved(true);
    };
    void run();
  }, [deviceAuth, t]);

  const enrollBiometric = async () => {
    if (!effectiveSecurityEditMode || !canManageSecurity) return;
    if (!biometricAvailable) {
      setBiometricMessage({ tone: 'warning', text: t('security.biometric.unavailable') });
      return;
    }

    setIsBiometricBusy(true);
    setBiometricMessage(null);
    try {
      const wasEnrolled = deviceAuth.isEnrolled;
      const verified = await deviceAuth.verifyOrEnroll(t('security.biometric.setupPrompt'));
      // Message is never surfaced: it only routes control flow to the catch below.
      if (!verified) throw new Error('device confirmation cancelled');
      setBiometricMessage({ tone: 'success', text: t(wasEnrolled ? 'security.biometric.verified' : 'security.biometric.created') });
      appendSecurityAuditEvent({
        tone: 'success',
        message: t(wasEnrolled ? 'security.audit.passkeyVerified' : 'security.audit.passkeyCreated'),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
    } catch {
      setBiometricMessage({ tone: 'warning', text: t('security.biometric.cancelled') });
      appendSecurityAuditEvent({
        tone: 'warning',
        message: t('security.audit.passkeyFailed'),
        context: selectedAlarmEntityId || t('security.page.title'),
      });
    } finally {
      setIsBiometricBusy(false);
    }
  };

  return {
    biometricAvailable,
    biometricAvailabilityResolved,
    biometricStatus,
    biometricMessage,
    isBiometricBusy,
    enrollBiometric,
  };
}
