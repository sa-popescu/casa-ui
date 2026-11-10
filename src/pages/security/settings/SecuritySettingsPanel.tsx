/**
 * The settings card that takes the shield's place in edit mode: which alarm
 * the page drives, how its commands are confirmed, and the device's passkey.
 */
import { AlertTriangle, Check, Settings } from 'lucide-react';
import GlassDropdown, { type GlassDropdownOption } from '../../../components/ui/GlassDropdown';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { SecurityAlarmProfile } from '../securityTypes';
import type { BiometricMessage } from './useDeviceConfirmationSetup';

export function SecuritySettingsPanel({
  alarmDropdownOptions,
  selectedAlarmEntityId,
  selectAlarmEntity,
  activeAlarmSecurityProfile,
  alarmHasCodeCapability,
  isAlarmCodeTextual,
  biometricStatus,
  enrollBiometric,
  isBiometricBusy,
  biometricAvailable,
  isDeviceEnrolled,
  biometricMessage,
}: {
  alarmDropdownOptions: GlassDropdownOption[];
  selectedAlarmEntityId: string | undefined;
  selectAlarmEntity: (entityId: string) => void;
  activeAlarmSecurityProfile: SecurityAlarmProfile | null;
  alarmHasCodeCapability: boolean;
  isAlarmCodeTextual: boolean;
  biometricStatus: string;
  enrollBiometric: () => void;
  isBiometricBusy: boolean;
  biometricAvailable: boolean;
  isDeviceEnrolled: boolean;
  biometricMessage: BiometricMessage | null;
}) {
  const { t } = useI18n();
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-light uppercase tracking-[0.28em] text-[color:var(--ui-text-tertiary)]">{t('security.settings.eyebrow')}</p>
          <h2 className="mt-2 text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.title')}</h2>
        </div>
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]"><Settings className="h-4 w-4 text-[color:var(--ui-text-secondary)]" /></span>
      </div>

      <div className="mt-5 space-y-4">
        <label className="block">
          <span className="text-xs font-light uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">{t('security.settings.alarmEntity')}</span>
          <GlassDropdown
            className="mt-2"
            options={alarmDropdownOptions}
            selected={alarmDropdownOptions.find((option) => option.id === selectedAlarmEntityId) ?? null}
            onChange={(option) => selectAlarmEntity(option.id)}
            placeholder={t('security.settings.alarmEntityPlaceholder')}
            disabled={alarmDropdownOptions.length === 0}
          />
        </label>

        <div className="dashboard-content-surface-soft rounded-xl p-3">
          <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.commandConfig')}</p>
          <p className="mt-1 text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
            {activeAlarmSecurityProfile
              ? t('security.settings.profileManaged')
              : alarmHasCodeCapability
                ? t(isAlarmCodeTextual ? 'security.settings.requiresCode' : 'security.settings.requiresPin')
                : t('security.settings.noLocalCode')}
          </p>
        </div>

        <div className="dashboard-content-surface-soft rounded-xl p-3">
          <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{t('security.settings.deviceConfirmation')}</p>
          <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">{biometricStatus}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={enrollBiometric} disabled={isBiometricBusy || !biometricAvailable} className="ui-button min-h-11 px-3 text-xs font-semibold">
              {isBiometricBusy
                ? t(isDeviceEnrolled ? 'security.settings.verifying' : 'security.settings.creating')
                : t(isDeviceEnrolled ? 'security.settings.verifyDevice' : 'security.settings.createPasskey')}
            </button>
          </div>
          {biometricMessage ? (
            <p
              className={cn(
                'mt-2 inline-flex items-center gap-1 text-xs',
                biometricMessage.tone === 'success' ? 'text-[color:var(--ui-success)]' : 'text-[color:var(--ui-warning)]',
              )}
              role="status"
            >
              {biometricMessage.tone === 'success'
                ? <Check className="h-3.5 w-3.5" aria-hidden="true" />
                : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
              {biometricMessage.text}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
