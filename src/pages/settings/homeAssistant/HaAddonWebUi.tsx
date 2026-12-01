// An add-on's own web interface inside Casa UI, below Casa UI's header with
// the way back to the add-on. Like Home Assistant's frontend, Casa UI asks for
// an ingress session for the reader, sets it as the cookie the Supervisor's
// proxy reads, and asks again every few minutes so the session never lapses
// while the page is open.

import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import NestedPageHeader from '../../../components/ui/NestedPageHeader';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_ADDON_INGRESS_TYPE, parseHaAddonIngress } from '../../../services/haAddonsProtocol';
import { setIngressSessionCookie } from '../../../services/haIngressSession';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine } from './HaAdminParts';
import { haAddonRoute } from './haSettingsRoutes';
import { haAdminErrorMessage } from './useHaAdmin';

// Home Assistant's frontend renews its session every minute; a session lasts
// fifteen minutes, so five keeps well clear of the end.
const RENEW_EVERY_MS = 5 * 60_000;

export function HaAddonWebUi({ slug, house, onNavigate }: { slug: string; house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { callApi, connected } = house;

  useEffect(() => {
    let cancelled = false;
    const open = async () => {
      if (!callApi || !connected) {
        setFailed(t('haSettings.status.offline'));
        return;
      }
      try {
        const answer = parseHaAddonIngress(
          await callApi({ type: HA_ADDON_INGRESS_TYPE, slug }, { reportError: false, throwOnError: true }),
        );
        if (cancelled) return;
        if (!answer) {
          setFailed(t('haSettings.addon.ui.failed'));
          return;
        }
        setIngressSessionCookie(answer.session);
        setUrl((current) => current ?? answer.url);
      } catch (error) {
        if (!cancelled) setFailed(haAdminErrorMessage(error) ?? t('haSettings.addon.ui.failed'));
      }
    };
    void open();
    const timer = window.setInterval(() => void open(), RENEW_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callApi, connected, slug, t]);

  return (
    <div className="dashboard-page-scroll !p-0 flex flex-col overflow-hidden pb-[calc(var(--app-safe-bottom)+5.5rem)] text-[color:var(--ui-text-primary)] sm:pb-0">
      <NestedPageHeader
        title={t('haSettings.addon.ui.title')}
        subtitle={t('haSettings.addon.ui.subtitle')}
        backLabel={t('haSettings.addons.title')}
        onBack={() => onNavigate(haAddonRoute(slug))}
        contentClassName="lg:!px-10"
      />
      <div className="relative min-h-0 flex-1">
        {failed ? (
          <div className="px-4 pt-6 sm:px-6 lg:px-10">
            <HaAdminFeedbackLine feedback={{ tone: 'danger', text: failed }} />
          </div>
        ) : !loaded ? (
          <p className="absolute inset-x-0 top-6 flex items-center justify-center gap-2 text-sm text-[color:var(--ui-text-secondary)]">
            <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
            {t('haSettings.addon.ui.loading')}
          </p>
        ) : null}
        {url && !failed ? (
          <iframe
            src={url}
            title={t('haSettings.addon.ui.title')}
            onLoad={() => setLoaded(true)}
            allow="fullscreen; clipboard-read; clipboard-write"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : null}
      </div>
    </div>
  );
}
