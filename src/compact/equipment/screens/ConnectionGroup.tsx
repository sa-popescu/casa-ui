import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { DEVICE_LOG_TYPE, parseConnectionLog, type ConnectionEvent } from '../../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { Group } from '../../devices/deviceSettingsUi';
import {
  CONNECTION_HISTORY_DAYS,
  buildConnectionHistoryRequest,
  parseStateRows,
  summarizeConnection,
  type ConnectionHistory,
} from './connectionHistory';
import { causeOfOutage } from './connectionCauses';
import { formatSpan } from './screenModel';

// The log is read again this often while the page shows.
const REFRESH_MS = 5 * 60_000;

type Status = 'loading' | 'ready' | 'failed';

function useConnectionHistory(
  entityId: string | null,
  deviceId: string,
  callApi: DashboardHaApiCaller | undefined,
  connected: boolean,
) {
  const [state, setState] = useState<{
    status: Status;
    history: ConnectionHistory | null;
    // Why each drop happened, from the integration (1.8.0 and later).
    events: ConnectionEvent[];
    at: number;
  }>({
    status: 'loading',
    history: null,
    events: [],
    at: Date.now(),
  });
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;

  useEffect(() => {
    if (!entityId || !connected) return undefined;
    let cancelled = false;
    const load = async () => {
      const call = callApiRef.current;
      if (!call) return;
      const now = Date.now();
      try {
        const [answer, log] = await Promise.all([
          call(buildConnectionHistoryRequest(entityId, now), { reportError: false, throwOnError: true }),
          // Without the log (an older integration or parent) the outages show without a cause.
          call({ type: DEVICE_LOG_TYPE, device_id: deviceId }, { reportError: false, throwOnError: true }).catch(() => null),
        ]);
        if (cancelled) return;
        const rows = parseStateRows(answer, entityId);
        const start = now - CONNECTION_HISTORY_DAYS * 86_400_000;
        setState({
          status: 'ready',
          history: summarizeConnection(rows, start, now),
          events: parseConnectionLog(log) ?? [],
          at: now,
        });
      } catch {
        if (!cancelled) setState((current) => ({ ...current, status: current.history ? 'ready' : 'failed' }));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connected, deviceId, entityId]);

  return state;
}

/**
 * A screen's connection over the last week, from Home Assistant's recorder:
 * the share of time it was connected, one strip per day, and the outages
 * longer than a minute, newest first.
 */
export function ConnectionGroup({
  entityId,
  deviceId,
  callApi,
  connected,
}: {
  entityId: string | null;
  deviceId: string;
  callApi: DashboardHaApiCaller | undefined;
  connected: boolean;
}) {
  const { t, formatDate, formatNumber } = useI18n();
  const { status, history, events, at } = useConnectionHistory(entityId, deviceId, callApi, connected);
  if (!entityId) return null;

  const dayLabel = (start: number, index: number) =>
    index === 0 ? t('equipment.connection.today') : index === 1 ? t('equipment.connection.yesterday') : formatDate(start, { weekday: 'short' });
  const time = (ms: number) => formatDate(ms, { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <Group title={t('equipment.connection.title')}>
      <li className="flex flex-col gap-3 px-4 py-3" data-testid="screen-connection">
        {status === 'loading' && !history ? (
          <span className="cx-eq-muted" role="status">{t('devices.list.loading')}</span>
        ) : status === 'failed' || !history ? (
          <span className="cx-eq-muted">{t('equipment.connection.unavailable')}</span>
        ) : (
          <>
            <span className="text-sm font-medium">
              {history.uptime === null
                ? t('equipment.connection.noData')
                : t('equipment.connection.uptime', {
                    days: CONNECTION_HISTORY_DAYS,
                    share: formatNumber(history.uptime * 100, { maximumFractionDigits: history.uptime > 0.99 ? 1 : 0 }),
                  })}
            </span>
            <div className="cx-eq-days" aria-hidden="true">
              {history.days.map((day, index) => (
                <div key={day.start} className="cx-eq-day">
                  <span>{dayLabel(day.start, index)}</span>
                  <span className="cx-eq-day__bar">
                    {day.segments.map((segment) => (
                      <span
                        key={segment.from}
                        data-online={segment.online === null ? 'unknown' : String(segment.online)}
                        style={{
                          left: `${((segment.from - day.start) / 86_400_000) * 100}%`,
                          width: `${Math.max(0.4, ((segment.to - segment.from) / 86_400_000) * 100)}%`,
                        }}
                      />
                    ))}
                  </span>
                </div>
              ))}
            </div>
            {history.outages.length === 0 ? (
              <span className="cx-eq-muted">{t('equipment.connection.noOutages')}</span>
            ) : (
              <ul className="cx-eq-rows">
                {history.outages.map((outage) => {
                  const { cause, recoveredAfter } = causeOfOutage(outage, events);
                  const length =
                    outage.to === null
                      ? t('equipment.connection.stillOffline', { span: formatSpan(at - outage.from, t) })
                      : t('equipment.connection.outage', { span: formatSpan(outage.to - outage.from, t) });
                  return (
                    <li key={outage.from} className="cx-eq-row" data-testid="screen-outage">
                      <span className="cx-eq-row__text">
                        <span>{time(outage.from)}</span>
                        <span className="cx-eq-muted">
                          {[
                            length,
                            cause ? t(`equipment.connection.cause.${cause}`) : null,
                            recoveredAfter !== null ? t('equipment.connection.recovered') : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </li>
    </Group>
  );
}
