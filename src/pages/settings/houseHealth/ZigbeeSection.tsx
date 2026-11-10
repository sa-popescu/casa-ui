import { useId, useMemo, useState } from 'react';
import { RadioTower } from 'lucide-react';
import { SegmentedControl, type SegmentedOption } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { sortZigbeeRows, type ZigbeeReport, type ZigbeeRow, type ZigbeeSortKey } from './model/zigbeeReport';
import type { ZigbeeRecovery } from './model/zigbeeRecovery';
import type { HealthSourceStatus, RecoveryHistoryState } from './houseHealthSources';
import {
  HEALTH_SECTION_IDS,
  HealthCard,
  HealthMeter,
  HealthNote,
  HealthTag,
  ShowMoreButton,
  useHealthTime,
  type HealthTone,
} from './HouseHealthParts';

const COLLAPSED_ROWS = 12;
const SORT_KEYS: readonly ZigbeeSortKey[] = ['lqi', 'rssi', 'lastSeen', 'name'];
const LINK_TONE: Record<ZigbeeRow['link'], HealthTone | undefined> = {
  weak: 'warning',
  fair: undefined,
  good: 'ok',
  unknown: undefined,
};

function ZigbeeItem({ row, now, onOpenDevice }: { row: ZigbeeRow; now: number; onOpenDevice: (deviceId: string) => void }) {
  const { t, formatNumber } = useI18n();
  const time = useHealthTime(now);
  const seen = row.lastSeenMs !== undefined ? t('houseHealth.zigbee.seen', { time: time.ago(row.lastSeenMs) }) : t('houseHealth.zigbee.neverSeen');
  const meta = [
    row.areaName,
    t(`houseHealth.zigbee.role.${row.role}` as TranslationKey),
    t(`houseHealth.zigbee.power.${row.power}` as TranslationKey),
    seen,
  ]
    .filter(Boolean)
    .join(' · ');
  const tone: HealthTone = !row.available ? 'critical' : LINK_TONE[row.link] ?? 'muted';
  const content = (
    <>
      <span className="cx-health-row__body">
        <span className="cx-health-row__title">{row.name}</span>
        <span className="cx-health-row__meta">{meta}</span>
        <span className="cx-health-row__tags">
          {row.available ? (
            <HealthTag tone={LINK_TONE[row.link]}>{t(`houseHealth.zigbee.link.${row.link}` as TranslationKey)}</HealthTag>
          ) : (
            <HealthTag tone="critical">{t('houseHealth.zigbee.offline')}</HealthTag>
          )}
        </span>
      </span>
      <span className="cx-health-signal">
        <span className="cx-health-signal__values">
          {t('houseHealth.zigbee.sort.lqi')} <strong>{row.lqi === null ? '—' : formatNumber(row.lqi)}</strong>
        </span>
        <HealthMeter percent={row.lqi === null ? 0 : (row.lqi / 255) * 100} tone={tone} />
        <span className="cx-health-signal__values">
          {row.rssi === null ? `${t('houseHealth.zigbee.sort.rssi')} —` : t('houseHealth.zigbee.rssiValue', { value: formatNumber(row.rssi) })}
        </span>
      </span>
    </>
  );
  const deviceId = row.deviceId;
  return (
    <li>
      {deviceId ? (
        <button
          type="button"
          className="cx-health-row cx-health-row--button"
          onClick={() => onOpenDevice(deviceId)}
        >
          {content}
        </button>
      ) : (
        <div className="cx-health-row">{content}</div>
      )}
    </li>
  );
}

function RecoveryBlock({
  recovery,
  history,
  interpretCoordinatorState,
  now,
}: {
  recovery: ZigbeeRecovery;
  history: RecoveryHistoryState;
  interpretCoordinatorState: (state: string) => 'ok' | 'problem' | 'unknown';
  now: number;
}) {
  const { t } = useI18n();
  const time = useHealthTime(now);
  const events = history.events.flatMap((event) => {
    if (recovery.lastResetEntityId && event.entityId === recovery.lastResetEntityId) {
      return event.state && event.state !== 'unavailable' && event.state !== 'unknown'
        ? [{ id: event.id, at: event.timestampMs, label: t('houseHealth.recovery.event.reset') }]
        : [];
    }
    if (recovery.coordinatorEntityId && event.entityId === recovery.coordinatorEntityId && event.state) {
      const health = interpretCoordinatorState(event.state);
      if (health === 'unknown') return [];
      return [{
        id: event.id,
        at: event.timestampMs,
        label: t(health === 'problem' ? 'houseHealth.recovery.event.down' : 'houseHealth.recovery.event.up'),
      }];
    }
    return [];
  });

  return (
    <>
      <h3 className="cx-health-subheading">{t('houseHealth.recovery.title')}</h3>
      {recovery.coordinatorEntityId ? (
        <p
          className="cx-health-status-line"
          data-tone={recovery.coordinatorHealth === 'ok' ? 'ok' : recovery.coordinatorHealth === 'problem' ? 'critical' : undefined}
        >
          {recovery.coordinatorHealth === 'ok'
            ? t('houseHealth.recovery.coordinatorOk')
            : recovery.coordinatorHealth === 'problem'
              ? t('houseHealth.recovery.coordinatorDown')
              : t('houseHealth.recovery.coordinatorUnknown')}
        </p>
      ) : null}
      {recovery.lastResetEntityId ? (
        <p className="cx-health-explain">
          {recovery.lastResetMs !== undefined
            ? t('houseHealth.recovery.lastReset', { time: time.dateTime(recovery.lastResetMs) })
            : t('houseHealth.recovery.noReset')}
        </p>
      ) : null}
      <h4 className="cx-health-subheading">{t('houseHealth.recovery.history')}</h4>
      {history.status === 'loading' || history.status === 'idle' ? null : events.length > 0 ? (
        <ol className="cx-health-timeline">
          {events.map((event) => (
            <li key={event.id}>
              <time dateTime={new Date(event.at).toISOString()}>{time.dateTime(event.at)}</time>
              <span>{event.label}</span>
            </li>
          ))}
        </ol>
      ) : (
        <HealthNote>
          {history.status === 'unavailable' ? t('houseHealth.recovery.historyUnavailable') : t('houseHealth.recovery.historyEmpty')}
        </HealthNote>
      )}
    </>
  );
}

export function ZigbeeSection({
  zigbee,
  status,
  showNetwork,
  recovery,
  history,
  interpretCoordinatorState,
  now,
  onRetry,
  onOpenDevice,
}: {
  zigbee: ZigbeeReport | null;
  status: HealthSourceStatus;
  /** False where the house has no ZHA: only the recovery helpers, if any, are shown. */
  showNetwork: boolean;
  recovery: ZigbeeRecovery | null;
  history: RecoveryHistoryState;
  interpretCoordinatorState: (state: string) => 'ok' | 'problem' | 'unknown';
  now: number;
  onRetry: () => void;
  onOpenDevice: (deviceId: string) => void;
}) {
  const { t } = useI18n();
  const listId = useId();
  const [sortKey, setSortKey] = useState<ZigbeeSortKey>('lqi');
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => sortZigbeeRows(zigbee?.devices ?? [], sortKey), [sortKey, zigbee]);
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const sortOptions: SegmentedOption<ZigbeeSortKey>[] = SORT_KEYS.map((key) => ({
    value: key,
    label: t(`houseHealth.zigbee.sort.${key}` as TranslationKey),
  }));
  const statusNote =
    status === 'unauthorized'
      ? t('houseHealth.zigbee.unauthorized')
      : status === 'unsupported'
        ? t('houseHealth.zigbee.unsupported')
        : status === 'error'
          ? t('houseHealth.zigbee.error')
          : status === 'loading' || status === 'idle'
            ? t('houseHealth.zigbee.loading')
            : null;

  return (
    <HealthCard
      id={HEALTH_SECTION_IDS.zigbee}
      icon={RadioTower}
      title={t('houseHealth.zigbee.title')}
      meta={
        zigbee
          ? [
              t('houseHealth.zigbee.meta', { count: zigbee.devices.length }),
              zigbee.coordinator ? t('houseHealth.zigbee.coordinator', { name: zigbee.coordinator.name }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
    >
      {showNetwork ? (
        <>
          <p className="cx-health-explain">{t('houseHealth.zigbee.explain')}</p>
          {zigbee ? (
            rows.length > 0 ? (
              <>
                <div className="cx-health-sort">
                  <SegmentedControl<ZigbeeSortKey>
                    label={t('houseHealth.zigbee.sortLabel')}
                    options={sortOptions}
                    value={sortKey}
                    onChange={(key) => setSortKey(key)}
                  />
                </div>
                <ul id={listId} className="cx-health-list">
                  {visible.map((row) => (
                    <ZigbeeItem key={row.ieee} row={row} now={now} onOpenDevice={onOpenDevice} />
                  ))}
                </ul>
                {rows.length > COLLAPSED_ROWS ? (
                  <ShowMoreButton expanded={expanded} total={rows.length} controls={listId} onToggle={() => setExpanded((value) => !value)} />
                ) : null}
              </>
            ) : (
              <HealthNote>{t('houseHealth.zigbee.empty')}</HealthNote>
            )
          ) : statusNote ? (
            <HealthNote
              tone={status === 'error' ? 'warning' : undefined}
              action={
                status === 'error' ? (
                  <button type="button" className="cx-health-button" onClick={onRetry}>
                    {t('houseHealth.retry')}
                  </button>
                ) : undefined
              }
            >
              {statusNote}
            </HealthNote>
          ) : null}
        </>
      ) : null}
      {recovery ? (
        <RecoveryBlock recovery={recovery} history={history} interpretCoordinatorState={interpretCoordinatorState} now={now} />
      ) : null}
    </HealthCard>
  );
}
