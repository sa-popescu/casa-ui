// Home Assistant's repairs: what an integration or Home Assistant itself asks
// the administrator to fix, worded in the reader's language when it can be.
// Ignore and Show again here; a repair with steps opens Home Assistant's own
// page inside Casa UI.

import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_ADMIN_REPAIRS_TYPE,
  HA_ADMIN_REPAIR_IGNORE_TYPE,
  parseHaRepairs,
  type HaRepair,
} from '../../../services/haAdminProtocol';
import { STATUS_DOT } from '../statusTone';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { haEmbeddedPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

// Markdown links and emphasis as plain words: the text is shown as it reads.
export function plainRepairText(text: string) {
  return text
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function repairTone(repair: HaRepair) {
  if (repair.ignored) return 'neutral' as const;
  return repair.severity === 'critical' || repair.severity === 'error' ? ('danger' as const) : ('warn' as const);
}

export function HaRepairsPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t, locale } = useI18n();
  const message = useMemo(() => ({ type: HA_ADMIN_REPAIRS_TYPE, language: locale }), [locale]);
  const { state, refresh } = useHaAdminResource(house, message, parseHaRepairs);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [showIgnored, setShowIgnored] = useState(false);
  const dateTime = useHaDateTime();

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const open = state.value.filter((repair) => !repair.ignored);
  const ignored = state.value.filter((repair) => repair.ignored);
  const shown = showIgnored ? [...open, ...ignored] : open;

  const ignore = async (repair: HaRepair, value: boolean) => {
    const answer = await action.run(
      `${repair.domain}:${repair.issueId}`,
      { type: HA_ADMIN_REPAIR_IGNORE_TYPE, domain: repair.domain, issue_id: repair.issueId, ignore: value },
      null,
    );
    if (answer !== undefined) await refresh();
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={open.length === 0 ? t('haSettings.repairs.none') : t('haSettings.repairs.summary', { count: open.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      <HaAdminFeedbackLine feedback={action.feedback} />
      {shown.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {shown.map((repair) => (
            <li key={`${repair.domain}:${repair.issueId}`} className="space-y-2 px-4 py-3.5">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[repairTone(repair)]}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{repair.title ?? repair.issueId}</p>
                  <p className="mt-0.5 text-xs text-[color:var(--ui-text-secondary)]">
                    {[repair.domain, dateTime(repair.created), repair.ignored ? t('haSettings.repairs.ignoredLabel') : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {repair.description ? (
                    <p className="mt-2 whitespace-pre-line text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                      {plainRepairText(repair.description)}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pl-[1.375rem]">
                {repair.isFixable && !repair.ignored ? (
                  <HaSmallButton onClick={() => onNavigate(haEmbeddedPageRoute('repairs'))}>
                    {t('haSettings.repairs.fix')}
                  </HaSmallButton>
                ) : null}
                <HaSmallButton
                  busy={action.busyKey === `${repair.domain}:${repair.issueId}`}
                  onClick={() => void ignore(repair, !repair.ignored)}
                >
                  {repair.ignored ? t('haSettings.repairs.unignore') : t('haSettings.repairs.ignore')}
                </HaSmallButton>
                {repair.learnMoreUrl ? (
                  <a
                    href={repair.learnMoreUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="ui-control inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                  >
                    {t('haSettings.repairs.learnMore')}
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {ignored.length > 0 ? (
        <button
          type="button"
          onClick={() => setShowIgnored((value) => !value)}
          className="px-1 text-sm font-medium text-[color:var(--ui-accent-text)]"
        >
          {showIgnored ? t('haSettings.repairs.hideIgnored') : t('haSettings.repairs.showIgnored', { count: ignored.length })}
        </button>
      ) : null}
    </div>
  );
}
