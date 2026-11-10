/**
 * The question asked before the alarm is triggered by hand (SOS). Confirming
 * hands the state on to the same guards every other alarm command goes through.
 */
import GlassModal from '../../../components/ui/GlassModal';
import { useI18n } from '../../../i18n/I18nProvider';

export function SecuritySosConfirmModal({
  dangerActionState,
  setDangerActionState,
  beginAlarmStateChange,
  isAuthBusy,
}: {
  dangerActionState: string | null;
  setDangerActionState: (state: string | null) => void;
  beginAlarmStateChange: (nextState: string) => void;
  isAuthBusy: boolean;
}) {
  const { t } = useI18n();
  return (
    <GlassModal
      isOpen={dangerActionState === 'triggered'}
      onClose={() => setDangerActionState(null)}
      title={t('security.sos.title')}
      eyebrow={t('security.sos.eyebrow')}
      description={t('security.sos.description')}
      size="sm"
      dismissible={!isAuthBusy}
      footer={
        <div className="grid w-full grid-cols-2 gap-2">
          <button type="button" onClick={() => setDangerActionState(null)} className="ui-button min-h-11 px-4 text-sm font-semibold">
            {t('security.sos.cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              const action = dangerActionState;
              setDangerActionState(null);
              if (action) beginAlarmStateChange(action);
            }}
            className="min-h-11 rounded-full border border-[color:color-mix(in_srgb,var(--ui-danger)_52%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-danger)_18%,transparent)] px-4 text-sm font-semibold text-[color:var(--ui-danger)]"
          >
            {t('security.sos.confirm')}
          </button>
        </div>
      }
    />
  );
}
