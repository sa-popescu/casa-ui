// How an appliance page calls a Home Assistant service: the call itself, and
// the toast that says so when it was not carried out.
import { useCallback } from 'react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { publishToast } from '../../../shell/toastBus';

export type ServiceCaller = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
/** The same shape, named for the call that also reports a failure. */
export type RunService = ServiceCaller;

/** A service call that says so when Home Assistant did not carry it out. */
export function useRunService(callService: ServiceCaller): RunService {
  const { t } = useI18n();
  return useCallback(
    async (domain, service, data) => {
      let ok = false;
      try {
        ok = await callService(domain, service, data);
      } catch (error) {
        console.error('[CasaUI:equipment] service call failed', { domain, service, error });
        ok = false;
      }
      if (!ok) {
        publishToast({
          tone: 'failure',
          title: t('equipment.command.failed'),
          dedupeKey: `equipment-failed-${domain}.${service}`,
          group: 'equipment-command',
        });
      }
      return ok;
    },
    [callService, t],
  );
}
