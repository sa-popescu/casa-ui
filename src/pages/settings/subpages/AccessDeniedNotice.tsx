// The card a Settings page shows in place of its content when this person
// may not open it.

import { LockKeyhole } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';

export function AccessDeniedNotice({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <LockKeyhole size={20} className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
        <div>
          <h2 className="font-semibold">{t('settings.accessUnavailable')}</h2>
          <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
            {message}
          </p>
        </div>
      </div>
    </section>
  );
}
