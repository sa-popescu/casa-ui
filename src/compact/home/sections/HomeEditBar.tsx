// Edit mode: the bar under Home's header, with the weather settings, the
// rebuild, the discard and the way out.
import { CloudSun, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CompactHomeEditing } from '../compactHomeTypes';

export function HomeEditBar({ editing }: { editing: CompactHomeEditing }) {
  const { t } = useI18n();
  return (
    <div className="cx-edit-bar" role="toolbar" aria-label={t('compact.edit.toolbar')}>
      <span className="cx-edit-bar__status">{editing.statusLabel ?? t('compact.edit.hint')}</span>
      {editing.onConfigureWeather ? (
        <button type="button" className="cx-header-button" onClick={editing.onConfigureWeather}>
          <CloudSun size={15} aria-hidden="true" />
          {t('cardSettings.weather.open')}
        </button>
      ) : null}
      {editing.onRegenerate ? (
        <button type="button" className="cx-header-button" onClick={editing.onRegenerate} disabled={editing.isBusy}>
          <RefreshCw size={15} aria-hidden="true" />
          {t('compact.edit.regenerate')}
        </button>
      ) : null}
      {editing.hasUnsavedChanges ? (
        <button type="button" className="cx-header-button" onClick={editing.onDiscard} disabled={editing.isBusy}>
          {t('compact.edit.discard')}
        </button>
      ) : null}
      <button type="button" className="cx-primary-button" onClick={editing.onDone} disabled={editing.isBusy}>
        {editing.isBusy ? t('compact.edit.saving') : t('compact.edit.done')}
      </button>
    </div>
  );
}
