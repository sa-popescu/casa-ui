import GlassModal from '../ui/GlassModal';
import { useI18n } from '../../i18n/I18nProvider';

export type SettingsConfirmDialogProps = {
  isOpen: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  /** danger for an action that removes something; default otherwise. */
  tone?: 'default' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
};

const BUTTON_BASE =
  'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)]';

// The app's confirmation step: the same GlassModal the floor delete and the
// sensitive-action gate use, with Cancel first (and focused first) so a stray
// Enter does not confirm, and theme tokens so both themes stay readable.
export function SettingsConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  tone = 'default',
  onConfirm,
  onCancel,
}: SettingsConfirmDialogProps) {
  const { t } = useI18n();
  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      description={description}
      size="sm"
      showCloseButton={false}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            className={`${BUTTON_BASE} border border-[color:var(--ui-border-strong)] bg-[color:var(--ui-surface-primary)] text-[color:var(--ui-text-primary)] hover:bg-[color:var(--ui-fill-tertiary)]`}
          >
            {t('settings.confirm.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`${BUTTON_BASE} ${
              tone === 'danger'
                ? 'bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)] hover:opacity-90'
                : 'bg-[color:var(--ui-accent-strong)] text-[color:var(--ui-accent-contrast)] hover:opacity-90'
            }`}
          >
            {confirmLabel}
          </button>
        </>
      }
    />
  );
}

export default SettingsConfirmDialog;
