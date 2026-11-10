/**
 * Writing and deleting an automation in Home Assistant, through the REST
 * channel the page was given. The path and the methods are checked by the
 * channel's allow-list, so they are fixed here and nowhere else in the builder.
 */
import React from 'react';
import type { HaRestCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaRestMethod } from '../../../services/panelBridgePayloads';
import { toErrorMessage } from '../page/errorMessage';

// The automation config route on the panel bridge. Home Assistant exposes
// automation CRUD only over REST (EditIdBasedConfigView), so this is the one
// path the workspace writes through, on either transport.
const AUTOMATION_CONFIG_PATH = 'config/automation/config';

export function useAutomationConfigChannel(onCallRest: HaRestCaller | undefined) {
  const { t } = useI18n();

  // One entry point for both transports. The caller passes a method and a
  // config id; whether the request travels through the panel bridge or the
  // direct connection was decided upstream.
  const callAutomationConfig = React.useCallback(
    async (method: HaRestMethod, configId: string, payload?: Record<string, unknown>) => {
      if (typeof onCallRest !== 'function') {
        throw new Error(t('automations.error.writeChannelUnavailable'));
      }
      return onCallRest(method, `${AUTOMATION_CONFIG_PATH}/${configId}`, payload);
    },
    [onCallRest, t],
  );

  const saveAutomationConfigOnHa = React.useCallback(
    async (configId: string, payload: Record<string, unknown>) => {
      try {
        await callAutomationConfig('POST', configId, payload);
      } catch (error) {
        throw new Error(
          t('automations.error.saveRequestFailed', {
            message: toErrorMessage(error, t('automations.error.saveFallback')),
          }),
        );
      }
    },
    [callAutomationConfig, t],
  );

  const deleteAutomationConfigOnHa = React.useCallback(
    async (configId: string) => {
      try {
        await callAutomationConfig('DELETE', configId);
      } catch (error) {
        throw new Error(
          t('automations.error.deleteRequestFailed', {
            message: toErrorMessage(error, t('automations.error.deleteFallback')),
          }),
        );
      }
    },
    [callAutomationConfig, t],
  );

  return { saveAutomationConfigOnHa, deleteAutomationConfigOnHa };
}
