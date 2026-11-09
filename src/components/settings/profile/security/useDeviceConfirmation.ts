// The device confirmation (a passkey on this browser) as the Profile page
// offers it: whether this device can use one, setting it up or verifying it,
// removing it after the app's own confirmation dialog, the feedback each step
// leaves, and the security audit events they record. The credential itself
// is handled by useDeviceAuth; this hook only calls it.

import { useEffect, useState } from 'react';
import { useDeviceAuth } from '../../../../hooks/useDeviceAuth';
import { useI18n } from '../../../../i18n/I18nProvider';
import { appendSecurityAuditEvent } from '../../../../services/securityAuth';
import type { ProfileSectionId } from '../../profileModels';

export type DeviceConfirmationFeedback = {
  tone: 'success' | 'error';
  text: string;
};

export type DeviceConfirmation = ReturnType<typeof useDeviceConfirmation>;

export function useDeviceConfirmation({
  currentUserId,
  displayEmail,
  displayName,
  isOpen,
  initialSection,
  navigationRoute,
}: {
  currentUserId?: string;
  displayEmail: string;
  displayName: string;
  isOpen: boolean;
  initialSection?: ProfileSectionId;
  navigationRoute?: string;
}) {
  const { t } = useI18n();
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityAvailable, setSecurityAvailable] = useState(false);
  const [isRemoveConfirmOpen, setIsRemoveConfirmOpen] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState<DeviceConfirmationFeedback | null>(null);

  const deviceAuth = useDeviceAuth({
    id: currentUserId || displayEmail,
    name: displayEmail,
    displayName,
  });

  // The feedback of an earlier visit is cleared each time the page opens or
  // its address changes, when useProfileView resets the view.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSecurityFeedback(null);
  }, [initialSection, isOpen, navigationRoute]);

  useEffect(() => {
    let active = true;
    void deviceAuth.isBiometricAvailable().then((available) => {
      if (active) {
        setSecurityAvailable(available);
      }
    });
    return () => {
      active = false;
    };
  }, [deviceAuth]);

  const handleVerifyOrEnroll = async () => {
    if (!securityAvailable || securityBusy) {
      return;
    }
    setSecurityBusy(true);
    setSecurityFeedback(null);
    const wasEnrolled = deviceAuth.isEnrolled;
    try {
      const verified = await deviceAuth.verifyOrEnroll(t('profile.deviceConfirmation.title'));
      if (!verified) {
        appendSecurityAuditEvent({
          tone: 'warning',
          message: t('profile.deviceConfirmation.failed'),
          context: t('profile.title'),
        });
        setSecurityFeedback({
          tone: 'error',
          text: t('profile.deviceConfirmation.failed'),
        });
        return;
      }
      appendSecurityAuditEvent({
        tone: 'success',
        message: wasEnrolled ? t('profile.deviceConfirmation.verified') : t('profile.deviceConfirmation.enrolled'),
        context: t('profile.title'),
      });
      setSecurityFeedback({
        tone: 'success',
        text: wasEnrolled
          ? t('profile.deviceConfirmation.verified')
          : t('profile.deviceConfirmation.enrolled'),
      });
    } finally {
      setSecurityBusy(false);
    }
  };

  // Asked in the app's own dialog; the removal itself is unchanged.
  const handleRemoveCredential = () => {
    setIsRemoveConfirmOpen(false);
    if (!deviceAuth.isEnrolled) {
      return;
    }
    deviceAuth.clearCredential();
    appendSecurityAuditEvent({
      tone: 'warning',
      message: t('profile.deviceConfirmation.removed'),
      context: t('profile.title'),
    });
    setSecurityFeedback({
      tone: 'success',
      text: t('profile.deviceConfirmation.removed'),
    });
  };

  return {
    isEnrolled: deviceAuth.isEnrolled,
    isAvailable: securityAvailable,
    isBusy: securityBusy,
    feedback: securityFeedback,
    isRemoveConfirmOpen,
    openRemoveConfirm: () => setIsRemoveConfirmOpen(true),
    closeRemoveConfirm: () => setIsRemoveConfirmOpen(false),
    verifyOrEnroll: handleVerifyOrEnroll,
    removeCredential: handleRemoveCredential,
  };
}
