// A Home Assistant page Casa UI does not draw itself, shown inside Casa UI
// with the way back to Settings. Casa UI is served by Home Assistant, so the
// page loads in the frame with the session the reader already has.

import { useState } from 'react';
import { ExternalLink, LoaderCircle } from 'lucide-react';
import NestedPageHeader from '../../../components/ui/NestedPageHeader';
import { useI18n } from '../../../i18n/I18nProvider';
import type { SettingsNavigate } from '../settingsPageTypes';
import { HA_SETTINGS_ROUTE, type HaEmbeddedPage } from './haSettingsRoutes';

export function HaEmbeddedPageView({
  page,
  onNavigate,
  backTo = HA_SETTINGS_ROUTE,
}: {
  page: HaEmbeddedPage;
  onNavigate: SettingsNavigate;
  backTo?: string;
}) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const title = t(page.titleKey);

  return (
    <div className="dashboard-page-scroll !p-0 flex flex-col overflow-hidden pb-[calc(var(--app-safe-bottom)+5.5rem)] text-[color:var(--ui-text-primary)] sm:pb-0">
      <NestedPageHeader
        title={title}
        subtitle={t('haSettings.embed.subtitle')}
        backLabel={t('haSettings.title')}
        onBack={() => onNavigate(backTo)}
        contentClassName="lg:!px-10"
        trailing={
          <a
            href={page.path}
            target="_top"
            aria-label={t('haSettings.embed.openInHa')}
            title={t('haSettings.embed.openInHa')}
            className="ui-control flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        }
      />
      <div className="relative min-h-0 flex-1">
        {!loaded ? (
          <p className="absolute inset-x-0 top-6 flex items-center justify-center gap-2 text-sm text-[color:var(--ui-text-secondary)]">
            <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
            {t('haSettings.embed.loading')}
          </p>
        ) : null}
        <iframe
          key={page.key}
          src={page.path}
          title={title}
          onLoad={() => setLoaded(true)}
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    </div>
  );
}
