import { useEffect, useRef, useState } from 'react';
import { MousePointerClick, Play, Sparkles, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import { ActionButton, StatusLine } from './DeviceParts';
import { formatAgo, readTimestampMs, useDetailClock } from './detailTime';

export type ActionCommands = {
  // Resolves true once Home Assistant accepted the call.
  onRun: () => Promise<boolean>;
  // Scripts only: stops a run in progress.
  onStop: () => void;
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
}: {
  entityId: string;
  entity: MockEntityState;
  name: string;
  commands: ActionCommands;
}) {
  const { t, locale } = useI18n();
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
    setPhase('sending');
    const accepted = await commands.onRun();
    if (mountedRef.current) setPhase(accepted ? 'done' : 'failed');
  };

  return (
    <>
      <ActionButton icon={ICONS[kind]} label={t(copy.run)} onClick={() => void run()} busy={phase === 'sending'} />
      <div className="cx-dev-lines">
        {/* Always in the page, so the outcome is announced when it arrives. */}
        <div role="status" aria-live="polite">
          {phase === 'done' ? <StatusLine tone="success">{t(copy.done, { name })}</StatusLine> : null}
          {phase === 'failed' ? <StatusLine tone="error">{t('detailDevices.detail.runFailed')}</StatusLine> : null}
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
