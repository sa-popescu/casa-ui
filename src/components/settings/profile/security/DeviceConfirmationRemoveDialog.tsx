// The app's own dialog that asks before the device confirmation is removed
// from this browser. The page keeps it mounted whatever view it shows.

import { useI18n } from '../../../../i18n/I18nProvider';
import SettingsConfirmDialog from '../../SettingsConfirmDialog';
import type { DeviceConfirmation } from './useDeviceConfirmation';

export function DeviceConfirmationRemoveDialog({ confirmation }: { confirmation: DeviceConfirmation }) {
  const { t } = useI18n();
  return (
    <SettingsConfirmDialog
      isOpen={confirmation.isRemoveConfirmOpen}
      title={t('profile.deviceConfirmation.removeTitle')}
      description={t('profile.deviceConfirmation.removeDescription')}
      confirmLabel={t('profile.deviceConfirmation.remove')}
      tone="danger"
      onCancel={confirmation.closeRemoveConfirm}
      onConfirm={confirmation.removeCredential}
    />
  );
}
