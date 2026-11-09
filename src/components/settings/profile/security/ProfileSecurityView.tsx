// The Profile's security view: the device confirmation card, then whether a
// passkey is set up and who has the final word on permissions (Home
// Assistant, which verifies every command).

import { Fingerprint, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { ProfileGroup } from '../parts/ProfileGroup';
import { ProfileRow } from '../parts/ProfileRow';
import { DeviceConfirmationCard } from './DeviceConfirmationCard';
import type { DeviceConfirmation } from './useDeviceConfirmation';

export function ProfileSecurityView({ confirmation }: { confirmation: DeviceConfirmation }) {
  const { t } = useI18n();
  return (
    <div className="space-y-7">
      <DeviceConfirmationCard confirmation={confirmation} />

      <ProfileGroup title={t('profile.deviceConfirmation.statusGroup')}>
        <ProfileRow
          icon={Fingerprint}
          title={t('profile.deviceConfirmation.passkey')}
          subtitle={t('profile.deviceConfirmation.passkeySubtitle')}
          value={confirmation.isEnrolled ? t('profile.deviceConfirmation.configured') : t('profile.deviceConfirmation.notConfigured')}
          tone={confirmation.isEnrolled ? 'success' : 'default'}
        />
        <ProfileRow
          icon={ShieldCheck}
          title={t('profile.deviceConfirmation.authority')}
          subtitle={t('profile.deviceConfirmation.authoritySubtitle')}
          value="Home Assistant"
        />
      </ProfileGroup>
    </div>
  );
}
