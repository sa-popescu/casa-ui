/**
 * The notice under the page header about the shared list of builder records,
 * with "try again" when there are changes Home Assistant has not got yet.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import type { SyncNoticeModel } from './syncNoticeModel';

export function SyncNotice({ notice, onRetry }: { notice: SyncNoticeModel | null; onRetry: () => unknown }) {
  const { t } = useI18n();
  if (!notice) {
    return null;
  }
  return (
    <div className="cx-automations-notice" data-tone={notice.tone} role="status">
      <p>{notice.text}</p>
      {notice.retry ? (
        <button type="button" className="cx-automations-action" onClick={() => void onRetry()}>
          {t('automations.sync.retry')}
        </button>
      ) : null}
    </div>
  );
}
