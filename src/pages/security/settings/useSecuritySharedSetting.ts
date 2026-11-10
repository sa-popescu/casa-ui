/**
 * The house's security settings as the page reads and edits them: which alarm
 * it drives and which sensors and cameras it shows, plus the message for a
 * change Home Assistant did not accept.
 */
import { useState } from 'react';
import { useSharedPresentationSetting } from '../../../hooks/useSharedPresentationSetting';
import { useI18n } from '../../../i18n/I18nProvider';
import type { SecurityPresentationConfiguration } from '../../../services/dashboardConfigurationRepository';
import { getSafeStorage } from '../../../services/safeStorage';
import {
  SECURITY_SHARED_ADOPTION_MARKER_KEY,
  applySecurityPresentationPatch,
  diffSecurityPresentation,
  isSameSecurityPresentation,
  isSecurityPresentationEmpty,
  readBrowserSecurityPresentation,
  toSharedSettingPublishResult,
  writeBrowserSecurityPresentation,
} from '../../../services/sharedPresentationSettings';
import type { PublishSecurityConfiguration } from '../securityTypes';

export function useSecuritySharedSetting({
  sharedSecurityConfiguration,
  canManageSecurity,
  onPublishSecurityConfiguration,
}: {
  sharedSecurityConfiguration: SecurityPresentationConfiguration | null | undefined;
  canManageSecurity: boolean;
  onPublishSecurityConfiguration: PublishSecurityConfiguration | undefined;
}) {
  const { t } = useI18n();
  const [settingsSaveError, setSettingsSaveError] = useState('');

  // The alarm and the visible sensors and cameras belong to the house, so every
  // device shows the same. Only a failed write is worth a message: the page then
  // falls back to what Home Assistant holds.
  const securitySetting = useSharedPresentationSetting<SecurityPresentationConfiguration>({
    shared: sharedSecurityConfiguration,
    canPublish: canManageSecurity,
    publish: typeof onPublishSecurityConfiguration === 'function'
      ? async (next, base) => toSharedSettingPublishResult(
        await onPublishSecurityConfiguration((current) =>
          applySecurityPresentationPatch(current, diffSecurityPresentation(base, next))),
      )
      : undefined,
    readBrowser: () => readBrowserSecurityPresentation(getSafeStorage()),
    writeBrowser: (value) => writeBrowserSecurityPresentation(getSafeStorage(), value),
    isEmpty: isSecurityPresentationEmpty,
    isEqual: isSameSecurityPresentation,
    adoptionMarkerKey: SECURITY_SHARED_ADOPTION_MARKER_KEY,
    onPublishFailed: () => setSettingsSaveError(t('security.settings.saveFailed')),
  });

  return {
    settingsSaveError,
    setSettingsSaveError,
    updateSecuritySetting: securitySetting.update,
    configuredAlarmEntityId: securitySetting.value.alarmEntityId ?? '',
    visibleSensorEntityIds: securitySetting.value.visibleSensorEntityIds,
    visibleCameraEntityIds: securitySetting.value.visibleCameraEntityIds,
  };
}
