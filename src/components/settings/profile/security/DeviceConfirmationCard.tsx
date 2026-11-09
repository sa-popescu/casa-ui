// The device confirmation card on the Profile's security view: what the
// confirmation does, the button that sets it up or verifies it, the remove
// button once it is set up, and the feedback of the last step.

import { CheckCircle2, Fingerprint, KeyRound, Trash2, XCircle } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { TONE_ICON_CLASS } from '../parts/profileToneClasses';
import type { DeviceConfirmation } from './useDeviceConfirmation';

export function DeviceConfirmationCard({ confirmation }: { confirmation: DeviceConfirmation }) {
  const { t } = useI18n();
  const { isEnrolled, isAvailable, isBusy, feedback } = confirmation;
  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-7">
      <div className="flex items-start gap-4">
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border ${
            isEnrolled
              ? TONE_ICON_CLASS.success
              : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
          }`}
        >
          <Fingerprint size={25} />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-semibold tracking-[-0.025em]">{t('profile.deviceConfirmation.title')}</p>
          <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
            {isEnrolled
              ? t('profile.deviceConfirmation.enrolledDescription')
              : t('profile.deviceConfirmation.availableDescription')}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void confirmation.verifyOrEnroll()}
          disabled={!isAvailable || isBusy}
          className="ui-button flex-1 gap-2 px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
        >
          <KeyRound size={16} />
          {isBusy
            ? t('profile.deviceConfirmation.verifying')
            : isEnrolled
              ? t('profile.deviceConfirmation.verify')
              : t('profile.deviceConfirmation.configure')}
        </button>
        {isEnrolled ? (
          <button
            type="button"
            onClick={confirmation.openRemoveConfirm}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-5 text-sm font-semibold text-[color:var(--ui-danger)]"
          >
            <Trash2 size={16} />
            {t('profile.deviceConfirmation.remove')}
          </button>
        ) : null}
      </div>

      {!isAvailable ? (
        <p className="mt-4 text-xs leading-5 text-[color:var(--ui-warning)]">
          {t('profile.deviceConfirmation.unavailable')}
        </p>
      ) : null}

      {feedback ? (
        <p
          className={`mt-4 flex items-start gap-2 text-xs leading-5 ${
            feedback.tone === 'success' ? 'text-[color:var(--ui-success)]' : 'text-[color:var(--ui-danger)]'
          }`}
        >
          {feedback.tone === 'success' ? (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
          ) : (
            <XCircle size={15} className="mt-0.5 shrink-0" />
          )}
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
