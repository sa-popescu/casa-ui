import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityState } from '../../../types/ha';
import { ActionButton, EntityRow, NumberControl, useFormatValue, type RunService } from './applianceControls';
import type { PanelProps } from './AppliancePanels';
import { findEntity, type Appliance, type ApplianceEntity } from './applianceModel';

/**
 * A self-cleaning litter box: what it measured, cleaning now, how it cleans by
 * itself, the last visits, and its calibration (asked again before a change).
 * Its parts are found by the names the integration gives them, which stay in
 * English whatever the language of the house.
 */

const HISTORY_HOURS = 48;
const MAX_HISTORY_ROWS = 8;

export function litterSlots(appliance: Appliance) {
  return {
    weight: findEntity(appliance, 'sensor', /weight|greutate/i),
    uses: findEntity(appliance, 'sensor', /daily.?uses|utiliz/i),
    time: findEntity(appliance, 'sensor', /daily.?time|timp/i),
    clean: findEntity(appliance, 'button', /^clean$|(^|_)clean$/i),
    empty: findEntity(appliance, 'button', /empty|gole/i),
    deodorize: findEntity(appliance, 'button', /^deodori|(^|_)deodorize$/i),
    calibrate: findEntity(appliance, 'button', /calibrat/i),
    autoClean: findEntity(appliance, 'switch', /induction.?clean/i),
    autoDeodorize: findEntity(appliance, 'switch', /auto.?deodori/i),
    delay: findEntity(appliance, 'number', /clean.?delay/i),
    interval: findEntity(appliance, 'number', /clean.?interval/i),
    sensitivity: findEntity(appliance, 'number', /sensitiv/i),
    capacity: findEntity(appliance, 'number', /capacity/i),
    sand: findEntity(appliance, 'number', /sand/i),
    childLock: appliance.entities.find((entity) => entity.domain === 'lock' && !entity.hidden),
    presence: findEntity(appliance, 'event', /presence/i),
  };
}

export function litterEntityIds(appliance: Appliance) {
  const ids = new Set(Object.values(litterSlots(appliance)).map((entity) => entity?.entityId ?? ''));
  // The events that never reported are listed apart, at the bottom.
  appliance.entities.filter((entity) => entity.domain === 'event').forEach((entity) => ids.add(entity.entityId));
  return ids;
}

type HistoryRow = { at: number; kind: 'visit' | 'clean'; weight?: number };

function toMs(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 10_000_000_000 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function seriesOf(payload: unknown, entityId: string): Array<Record<string, unknown>> {
  if (typeof payload !== 'object' || payload === null) return [];
  const series = (payload as Record<string, unknown>)[entityId];
  return Array.isArray(series) ? series.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null) : [];
}

/** Visits (the cat left) and cleanings asked for, newest first, with the weight measured then. */
export function buildLitterHistory(payload: unknown, slots: ReturnType<typeof litterSlots>): HistoryRow[] {
  const weights = slots.weight
    ? seriesOf(payload, slots.weight.entityId)
        .map((row) => ({ at: toMs(row.lc ?? row.lu), value: Number(row.s) }))
        .filter((row): row is { at: number; value: number } => row.at !== undefined && Number.isFinite(row.value))
    : [];
  const weightNear = (at: number) => {
    // The scale reports within a few minutes of the visit.
    const after = weights.find((row) => row.at >= at - 60_000 && row.at <= at + 10 * 60_000);
    return after?.value;
  };
  const rows: HistoryRow[] = [];
  if (slots.presence) {
    seriesOf(payload, slots.presence.entityId).forEach((row) => {
      const attributes = (row.a ?? row.attributes) as Record<string, unknown> | undefined;
      const at = toMs(row.s) ?? toMs(row.lc ?? row.lu);
      if (at === undefined || attributes?.event_type !== 'leave') return;
      rows.push({ at, kind: 'visit', weight: weightNear(at) });
    });
  }
  if (slots.clean) {
    seriesOf(payload, slots.clean.entityId).forEach((row, index) => {
      // The first row is the state before the window: not a press in it.
      if (index === 0) return;
      const at = toMs(row.s);
      if (at !== undefined) rows.push({ at, kind: 'clean' });
    });
  }
  return rows.sort((left, right) => right.at - left.at).slice(0, MAX_HISTORY_ROWS);
}

function useLitterHistory(appliance: Appliance, callApi: DashboardHaApiCaller | undefined, refreshKey: string) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const slots = litterSlots(appliance);
  const ids = [slots.presence?.entityId, slots.clean?.entityId, slots.weight?.entityId].filter((id): id is string => Boolean(id));
  const idsKey = ids.join(',');
  useEffect(() => {
    const call = callApiRef.current;
    if (!call || !idsKey) return undefined;
    let cancelled = false;
    const now = Date.now();
    call(
      {
        type: 'history/history_during_period',
        start_time: new Date(now - HISTORY_HOURS * 3_600_000).toISOString(),
        end_time: new Date(now).toISOString(),
        entity_ids: idsKey.split(','),
        include_start_time_state: true,
        significant_changes_only: false,
        minimal_response: false,
        no_attributes: false,
      },
      { reportError: false, throwOnError: true },
    ).then(
      (answer) => {
        if (!cancelled) setRows(buildLitterHistory(answer, litterSlots(appliance)));
      },
      () => {
        if (!cancelled) setRows((current) => current ?? []);
      },
    );
    return () => {
      cancelled = true;
    };
    // The history is read again when a visit or a cleaning is reported.
  }, [appliance, idsKey, refreshKey]);
  return rows;
}

function NumberRow({ entity, state, run, label, description }: { entity?: ApplianceEntity; state?: HaEntityState; run: RunService; label: string; description?: string }) {
  if (!entity) return null;
  return <NumberControl entity={entity} state={state} run={run} label={label} description={description} />;
}

export function LitterPanel({ appliance, states, run, callApi }: PanelProps & { callApi?: DashboardHaApiCaller }) {
  const { t, formatDate } = useI18n();
  const format = useFormatValue();
  const slots = litterSlots(appliance);
  const stateOf = (entity?: ApplianceEntity) => (entity ? states[entity.entityId] : undefined);
  const weightState = stateOf(slots.weight);
  const weight = Number(weightState?.state);
  const weightUnit = typeof weightState?.rawAttributes?.unit_of_measurement === 'string' ? weightState.rawAttributes.unit_of_measurement : '';
  const weightText = Number.isFinite(weight)
    ? weightUnit === 'g' && weight >= 1000
      ? format(weight / 1000, 'kg', 0.1)
      : format(weight, weightUnit || undefined)
    : '—';
  const weightAt = typeof weightState?.rawAttributes?.__last_changed === 'string' ? Date.parse(weightState.rawAttributes.__last_changed) : Number.NaN;
  const uses = Number(stateOf(slots.uses)?.state);
  const seconds = Number(stateOf(slots.time)?.state);
  const refreshKey = `${stateOf(slots.presence)?.state ?? ''}|${stateOf(slots.clean)?.state ?? ''}`;
  const history = useLitterHistory(appliance, callApi, refreshKey);
  const silent = appliance.entities.filter((entity) => entity.domain === 'event' && !entity.hidden && states[entity.entityId]?.state === 'unknown');
  const time = (ms: number) => formatDate(ms, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const press = (entity?: ApplianceEntity) => () => entity && void run('button', 'press', { entity_id: entity.entityId });
  const unavailable = (entity?: ApplianceEntity) => !entity || !stateOf(entity) || stateOf(entity)?.state === 'unavailable';

  return (
    <div className="cx-eq-columns">
      <div className="cx-eq-column">
        <div className="cx-eq-stats">
          {slots.weight ? (
            <div className="cx-eq-stat">
              <span className="cx-eq-stat__label">{t('equipment.litter.weight')}</span>
              <span className="cx-eq-stat__value">{weightText}</span>
              {Number.isFinite(weightAt) ? <span className="cx-eq-stat__note">{t('equipment.litter.weightAt', { time: time(weightAt) })}</span> : null}
            </div>
          ) : null}
          {slots.uses ? (
            <div className="cx-eq-stat">
              <span className="cx-eq-stat__label">{t('equipment.litter.visitsToday')}</span>
              <span className="cx-eq-stat__value">{Number.isFinite(uses) ? format(uses) : '—'}</span>
            </div>
          ) : null}
          {slots.time ? (
            <div className="cx-eq-stat">
              <span className="cx-eq-stat__label">{t('equipment.litter.timeToday')}</span>
              <span className="cx-eq-stat__value">
                {Number.isFinite(seconds)
                  ? seconds >= 60
                    ? t('equipment.litter.minutesSeconds', { minutes: Math.floor(seconds / 60), seconds: Math.round(seconds % 60) })
                    : t('equipment.litter.seconds', { count: Math.round(seconds) })
                  : '—'}
              </span>
              {Number.isFinite(seconds) && Number.isFinite(uses) && uses > 0 ? (
                <span className="cx-eq-stat__note">{t('equipment.litter.perVisit', { count: Math.round(seconds / uses) })}</span>
              ) : null}
            </div>
          ) : null}
        </div>

        <section className="cx-eq-panel" aria-label={t('equipment.litter.actions')}>
          <div className="cx-eq-buttons">
            {slots.clean ? <ActionButton label={t('equipment.litter.cleanNow')} disabled={unavailable(slots.clean)} onRun={press(slots.clean)} /> : null}
            {slots.empty ? (
              <ActionButton
                label={t('equipment.litter.empty')}
                confirmText={t('equipment.litter.emptyConfirm')}
                disabled={unavailable(slots.empty)}
                onRun={press(slots.empty)}
              />
            ) : null}
            {slots.deodorize ? <ActionButton label={t('equipment.litter.deodorize')} disabled={unavailable(slots.deodorize)} onRun={press(slots.deodorize)} /> : null}
          </div>
        </section>

        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.litter.auto')}</h2>
          <ul className="cx-eq-rows">
            {slots.autoClean ? (
              <EntityRow entity={{ ...slots.autoClean, label: t('equipment.litter.autoClean') }} state={stateOf(slots.autoClean)} run={run} description={t('equipment.litter.autoCleanHint')} />
            ) : null}
            <NumberRow entity={slots.delay} state={stateOf(slots.delay)} run={run} label={t('equipment.litter.delay')} description={t('equipment.litter.delayHint')} />
            <NumberRow entity={slots.interval} state={stateOf(slots.interval)} run={run} label={t('equipment.litter.interval')} description={t('equipment.litter.intervalHint')} />
            {slots.autoDeodorize ? (
              <EntityRow entity={{ ...slots.autoDeodorize, label: t('equipment.litter.autoDeodorize') }} state={stateOf(slots.autoDeodorize)} run={run} />
            ) : null}
            {slots.childLock ? (
              <EntityRow entity={{ ...slots.childLock, label: t('equipment.litter.childLock') }} state={stateOf(slots.childLock)} run={run} description={t('equipment.litter.childLockHint')} />
            ) : null}
          </ul>
        </section>
      </div>

      <div className="cx-eq-column">
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.litter.history', { hours: HISTORY_HOURS })}</h2>
          {history === null ? (
            <span className="cx-eq-muted" role="status">{t('devices.list.loading')}</span>
          ) : history.length === 0 ? (
            <span className="cx-eq-muted">{t('equipment.litter.historyEmpty')}</span>
          ) : (
            <ul className="cx-eq-rows">
              {history.map((row) => (
                <li key={`${row.kind}-${row.at}`} className="cx-eq-row">
                  <span className="cx-eq-row__text">
                    <span>{time(row.at)}</span>
                    <span className="cx-eq-muted">
                      {row.kind === 'clean'
                        ? t('equipment.litter.cleaned')
                        : row.weight !== undefined
                          ? t('equipment.litter.visitWeight', { weight: weightUnit === 'g' ? format(row.weight / 1000, 'kg', 0.1) : format(row.weight, weightUnit || undefined) })
                          : t('equipment.litter.visit')}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {slots.sensitivity || slots.capacity || slots.sand || slots.calibrate ? (
          <section className="cx-eq-panel">
            <h2 className="cx-eq-panel__title">{t('equipment.litter.calibration')}</h2>
            <ul className="cx-eq-rows">
              <NumberRow entity={slots.sensitivity} state={stateOf(slots.sensitivity)} run={run} label={t('equipment.litter.sensitivity')} description={t('equipment.litter.sensitivityHint')} />
              <NumberRow entity={slots.capacity} state={stateOf(slots.capacity)} run={run} label={t('equipment.litter.capacity')} />
              <NumberRow entity={slots.sand} state={stateOf(slots.sand)} run={run} label={t('equipment.litter.sand')} />
            </ul>
            {slots.calibrate ? (
              <ActionButton
                label={t('equipment.litter.calibrate')}
                confirmText={t('equipment.litter.calibrateConfirm')}
                disabled={unavailable(slots.calibrate)}
                onRun={press(slots.calibrate)}
              />
            ) : null}
          </section>
        ) : null}

        {silent.length > 0 ? (
          <details className="cx-eq-details">
            <summary>{t('equipment.litter.silent', { count: silent.length })}</summary>
            <div>
              <p className="cx-eq-muted">{t('equipment.litter.silentHint', { names: silent.map((entity) => entity.label).join(', ') })}</p>
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}
