import { Sparkles } from 'lucide-react';
import GlassButton from '../ui/GlassButton';
import { useI18n } from '../../i18n/I18nProvider';

type DashboardGeneratorBannerProps = {
  rooms: number;
  cards: number;
  busy?: boolean;
  onBuild: () => void;
  onDismiss: () => void;
};

/**
 * Offers to build Home out of the rooms Home Assistant already knows about.
 *
 * Shown only when the dashboard holds cards someone arranged and nothing the
 * generator wrote, so it is an offer rather than a nag: an empty dashboard is
 * built without asking, and one that already has generated sections is rebuilt
 * from the edit toolbar.
 */
export function DashboardGeneratorBanner({ rooms, cards, busy = false, onBuild, onDismiss }: DashboardGeneratorBannerProps) {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="dashboard-generator-banner-title"
      className="liquid-glass-navigation mx-auto w-full max-w-3xl p-3.5 text-[color:var(--ui-text-primary)] sm:p-4"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sky-300/24 bg-sky-500/12 text-sky-300">
          <Sparkles size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="dashboard-generator-banner-title" className="text-sm font-semibold">
            {t('home.generator.bannerTitle')}
          </h2>
          <p className="mt-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
            {t('home.generator.bannerBody', { rooms, cards })}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <GlassButton size="sm" onClick={onDismiss} disabled={busy} className="justify-center">
          {t('home.generator.notNow')}
        </GlassButton>
        <GlassButton size="sm" variant="primary" onClick={onBuild} disabled={busy} className="justify-center">
          <Sparkles size={14} aria-hidden />
          {t('home.generator.build')}
        </GlassButton>
      </div>
    </section>
  );
}

export default DashboardGeneratorBanner;
