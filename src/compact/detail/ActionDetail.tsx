import { useEffect, useRef, useState } from 'react';
import { MousePointerClick, Play, Sparkles, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import { readCommandFeedback } from '../../components/dashboard/mainboard/commandFeedbackModel';
import { ActionButton, StatusLine } from './DeviceParts';
import { formatAgo, readTimestampMs, useDetailClock } from './detailTime';
import { findMeterSubmission } from './meterSubmission';

export type ActionCommands = {
  // Resolves true once Home Assistant accepted the call.
  onRun: () => Promise<boolean>;
  // Scripts only: stops a run in progress.
  onStop: () => void;
  // Sets a number helper first, such as the meter index a button sends.
  onSetValue?: (entityId: string, value: number) => Promise<boolean>;
};

type ActionKind = 'scene' | 'script' | 'button';

export function actionKindOf(entityId: string): ActionKind {
  const domain = entityId.split('.')[0];
  if (domain === 'scene') return 'scene';
  if (domain === 'script') return 'script';
  return 'button';
}

const COPY: Record<ActionKind, { run: TranslationKey; done: TranslationKey; last: TranslationKey }> = {
  scene: { run: 'detailDevices.detail.activate', done: 'detailDevices.detail.doneScene', last: 'detailDevices.detail.lastActivated' },
  script: { run: 'detailDevices.detail.run', done: 'detailDevices.detail.doneScript', last: 'detailDevices.detail.lastRun' },
  button: { run: 'detailDevices.detail.press', done: 'detailDevices.detail.donePress', last: 'detailDevices.detail.lastPressed' },
};

const ICONS = { scene: Sparkles, script: Play, button: MousePointerClick } as const;

// Scenes, scripts and buttons do one thing: one big button, a line that says
// what ran once Home Assistant accepted it, and when it last ran.
export function ActionDetail({
  entityId,
  entity,
  name,
  commands,
  states,
}: {
  entityId: string;
  entity: HaEntityState;
  name: string;
  commands: ActionCommands;
  states?: HaEntityStateMap;
}) {
  const { t, locale } = useI18n();
  const meter = findMeterSubmission(entityId, states);
  const indexValue = meter?.index ? Number(meter.index.state) : Number.NaN;
  const [draftIndex, setDraftIndex] = useState<string | null>(null);
  const shownIndex = draftIndex ?? (Number.isFinite(indexValue) ? String(Math.round(indexValue)) : '');
  const [meterProblem, setMeterProblem] = useState<string | null>(null);
  const now = useDetailClock();
  const kind = actionKindOf(entityId);
  const copy = COPY[kind];
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // A scene's and a button's state is the moment it last ran; a script keeps
  // that in `last_triggered` and is "on" while it runs.
  const lastRun = readTimestampMs(kind === 'script' ? entity.rawAttributes?.last_triggered : entity.state);
  const scriptRunning = kind === 'script' && entity.state === 'on';

  const run = async () => {
    setMeterProblem(null);
    if (meter?.index && commands.onSetValue) {
      const value = Number(shownIndex.replace(/\s/g, '').replace(',', '.'));
      if (!shownIndex.trim() || !Number.isFinite(value) || value < 0) {
        setMeterProblem(t('detailDevices.meter.invalid'));
        return;
      }
      if (meter.lastReading !== undefined && value < meter.lastReading) {
        setMeterProblem(t('detailDevices.meter.belowLast', { last: String(meter.lastReading) }));
        return;
      }
      setPhase('sending');
      // An unchanged helper reports no new state, so it is only set when it differs.
      if (value !== indexValue) {
        const stored = await commands.onSetValue(meter.indexEntityId, value);
        if (!mountedRef.current) return;
        if (!stored) {
          setPhase('failed');
          return;
        }
      }
    }
    setPhase('sending');
    const accepted = await commands.onRun();
    if (mountedRef.current) setPhase(accepted ? 'done' : 'failed');
  };

  // Home Assistant's own words for the refusal, when it gave any: they say
  // what is wrong ("the reading window is closed"), a generic line does not.
  const feedback = readCommandFeedback(entity.rawAttributes);
  const refusal = phase === 'failed' && feedback?.state === 'failed' ? feedback.errorMessage?.trim() : undefined;
  const windowClosed = meter?.windowOpen === false;
  const meterBlocked = Boolean(meter) && (windowClosed || !meter?.index);

  return (
    <>
      {meter ? (
        <div className="cx-field" data-testid="meter-submission">
          <label className="cx-field__label" htmlFor={`meter-${entityId}`}>{t('detailDevices.meter.label')}</label>
          {meter.index ? (
            <input
              id={`meter-${entityId}`}
              className="cx-field__input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={shownIndex}
              onChange={(event) => setDraftIndex(event.target.value)}
            />
          ) : null}
          <p className="cx-field__hint">
            {!meter.index
              ? t('detailDevices.meter.missingHelper', { entity: meter.indexEntityId })
              : windowClosed
                ? meter.windowPeriod
                  ? t('detailDevices.meter.windowClosedPeriod', { period: meter.windowPeriod })
                  : t('detailDevices.meter.windowClosed')
                : meter.lastReading !== undefined
                  ? t('detailDevices.meter.last', { last: String(meter.lastReading), unit: meter.unit ?? '' }).trim()
                  : t('detailDevices.meter.hint')}
          </p>
        </div>
      ) : null}
      <ActionButton
        icon={ICONS[kind]}
        label={meter ? t('detailDevices.meter.send') : t(copy.run)}
        onClick={() => void run()}
        busy={phase === 'sending'}
        disabled={meterBlocked}
      />
      <div className="cx-dev-lines">
        {/* Always in the page, so the outcome is announced when it arrives. */}
        <div role="status" aria-live="polite">
          {phase === 'done' ? <StatusLine tone="success">{t(copy.done, { name })}</StatusLine> : null}
          {meterProblem ? <StatusLine tone="error">{meterProblem}</StatusLine> : null}
          {phase === 'failed' ? (
            <StatusLine tone="error">
              {refusal ? t('detailDevices.detail.runRefused', { reason: refusal }) : t('detailDevices.detail.runFailed')}
            </StatusLine>
          ) : null}
        </div>
        <StatusLine>
          {lastRun !== undefined ? t(copy.last, { time: formatAgo(lastRun, now, locale) }) : t('detailDevices.detail.neverRun')}
        </StatusLine>
      </div>
      {scriptRunning ? (
        <div className="cx-button-row">
          <span className="cx-dev-running">{t('detailDevices.tile.running')}</span>
          <button type="button" className="cx-secondary-button" onClick={commands.onStop}>
            <Square size={14} aria-hidden="true" />
            {t('detailDevices.detail.stop')}
          </button>
        </div>
      ) : null}
    </>
  );
}
