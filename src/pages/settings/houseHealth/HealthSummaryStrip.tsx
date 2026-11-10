import { CircleCheck, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HouseHealthReport } from './model/houseHealthReport';
import { HEALTH_SECTION_IDS, jumpToHealthSection } from './HouseHealthParts';

type Chip = { key: string; label: string; tone: 'critical' | 'warning' | 'neutral'; target: string };

function chipsFor(report: HouseHealthReport, t: (key: TranslationKey, parameters?: Record<string, number>) => string): Chip[] {
  const { sections } = report.summary;
  const chips: Chip[] = [];
  const batteries = sections.batteries.critical + sections.batteries.warning;
  if (batteries > 0) {
    chips.push({
      key: 'batteries',
      label: t('houseHealth.chip.batteries', { count: batteries }),
      tone: sections.batteries.critical > 0 ? 'critical' : 'warning',
      target: HEALTH_SECTION_IDS.batteries,
    });
  }
  const integrations = sections.integrations.critical + sections.integrations.warning;
  if (integrations > 0) {
    chips.push({
      key: 'integrations',
      label: t('houseHealth.chip.integrations', { count: integrations }),
      tone: sections.integrations.critical > 0 ? 'critical' : 'warning',
      target: HEALTH_SECTION_IDS.devices,
    });
  }
  if (sections.devices.warning > 0) {
    chips.push({
      key: 'devices',
      label: t('houseHealth.chip.devices', { count: sections.devices.warning }),
      tone: 'warning',
      target: HEALTH_SECTION_IDS.devices,
    });
  }
  if (sections.zigbee.critical > 0) {
    chips.push({ key: 'coordinator', label: t('houseHealth.chip.coordinator'), tone: 'critical', target: HEALTH_SECTION_IDS.zigbee });
  }
  const weakLinks = report.zigbee?.devices.filter((device) => device.available && device.link === 'weak').length ?? 0;
  if (weakLinks > 0) {
    chips.push({ key: 'zigbee', label: t('houseHealth.chip.zigbee', { count: weakLinks }), tone: 'neutral', target: HEALTH_SECTION_IDS.zigbee });
  }
  if (report.updates.length > 0) {
    chips.push({
      key: 'updates',
      label: t('houseHealth.chip.updates', { count: report.updates.length }),
      tone: 'neutral',
      target: HEALTH_SECTION_IDS.updates,
    });
  }
  return chips;
}

/** The verdict at the top: all good, or how many things need attention and where. */
export function HealthSummaryStrip({ report }: { report: HouseHealthReport }) {
  const { t } = useI18n();
  const { attentionCount, criticalCount, warningCount } = report.summary;
  const tone = criticalCount > 0 ? 'critical' : attentionCount > 0 ? 'warning' : 'ok';
  const Icon = tone === 'critical' ? ShieldAlert : tone === 'warning' ? TriangleAlert : CircleCheck;
  const chips = chipsFor(report, t);
  const detail =
    attentionCount === 0
      ? t('houseHealth.summary.allGoodDetail')
      : [
          criticalCount > 0 ? t('houseHealth.summary.critical', { count: criticalCount }) : null,
          warningCount > 0 ? t('houseHealth.summary.warning', { count: warningCount }) : null,
        ]
          .filter(Boolean)
          .join(' · ');

  return (
    <section className="cx-health-summary" data-tone={tone} aria-label={t('houseHealth.title')}>
      <div className="cx-health-summary__head">
        <span className="cx-health-summary__badge" aria-hidden="true">
          <Icon size={22} strokeWidth={2} />
        </span>
        {/* Read out again only when the verdict itself changes. */}
        <div aria-live="polite">
          <p className="cx-health-summary__headline">
            {attentionCount === 0
              ? t('houseHealth.summary.allGood')
              : t('houseHealth.summary.attention', { count: attentionCount })}
          </p>
          <p className="cx-health-summary__detail">{detail}</p>
        </div>
      </div>
      {chips.length > 0 ? (
        <ul className="cx-health-chips" aria-label={t('houseHealth.summary.chipsLabel')}>
          {chips.map((chip) => (
            <li key={chip.key}>
              <button
                type="button"
                className="cx-health-chip"
                data-tone={chip.tone === 'neutral' ? undefined : chip.tone}
                onClick={() => jumpToHealthSection(chip.target)}
              >
                {chip.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
