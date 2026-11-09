// The frame of every page below the Settings hub: a header with the way back,
// then the page's content at the shared width and gutters.

import type React from 'react';
import NestedPageHeader from '../../components/ui/NestedPageHeader';
import { useI18n } from '../../i18n/I18nProvider';

export function SettingsDetailShell({
  title,
  subtitle,
  onBack,
  backLabel,
  children,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  backLabel?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="dashboard-page-scroll !p-0 text-[color:var(--ui-text-primary)]">
      <NestedPageHeader
        title={title}
        subtitle={subtitle}
        backLabel={backLabel ?? t('settings.back')}
        onBack={onBack}
        contentClassName="lg:!px-10"
      />
      <main className="dashboard-page-content-wide px-4 pb-[calc(var(--app-safe-bottom)+6.25rem)] pt-4 sm:px-6 sm:pb-6 sm:pt-5 lg:px-10">
        {children}
      </main>
    </div>
  );
}
