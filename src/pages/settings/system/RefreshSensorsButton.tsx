// The "Refresh sensors" pill in the header of a System page card.

import { RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

export function RefreshSensorsButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2 text-xs font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:bg-[color:var(--ui-surface-glass-strong)] disabled:cursor-not-allowed disabled:opacity-45"
    >
      <RefreshCw size={14} /> {t('settings.system.refreshSensors')}
    </button>
  );
}
