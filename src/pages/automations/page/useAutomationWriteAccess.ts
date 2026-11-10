/**
 * Whether this session may write automations, and the sentence shown when it
 * may not.
 */
import React from 'react';
import type { HaRestCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../../i18n/I18nProvider';

export function useAutomationWriteAccess({
  connected,
  automationConfigChannelAvailable,
  canManageAutomations,
  onCallRest,
}: {
  connected: boolean;
  automationConfigChannelAvailable: boolean;
  canManageAutomations: boolean;
  onCallRest: HaRestCaller | undefined;
}) {
  const { t } = useI18n();

  // Writing an automation needs three things at once: a live connection, a
  // transport that carries the automation config route, and an administrator
  // session. Each missing one gets its own message rather than a dead button.
  const canWriteAutomations = Boolean(
    connected && automationConfigChannelAvailable && canManageAutomations && onCallRest,
  );
  const writeBlockedReason = React.useMemo(() => {
    if (!connected || canWriteAutomations) {
      return null;
    }
    if (!canManageAutomations) {
      return t('automations.write.adminRequired');
    }
    return t('automations.write.channelUnavailable');
  }, [canManageAutomations, canWriteAutomations, connected, t]);

  return { canWriteAutomations, writeBlockedReason };
}
