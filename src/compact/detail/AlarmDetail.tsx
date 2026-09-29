import { useEffect, useId, useRef, useState } from 'react';
import { House, LoaderCircle, Moon, Plane, Shield, ShieldCheck, ShieldOff, ShieldPlus, Siren, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { TileTone } from '../../components/compact';
import type { MockEntityState } from '../../types/ha';
import { DetailSection } from './DetailParts';
import { describeAlarm, type AlarmMode } from './alarmModel';
import { SecurityActivity } from './SecurityActivity';
import { SecurityState } from './SecurityParts';
import type { DetailActivity } from './securityActivityModel';
import './security.css';

// Both go through MainBoard's alarm flow, which asks for the code on its keypad
// (or for a device confirmation) whenever the panel or the card requires one.
export type AlarmCommands = {
  onArm: (mode: AlarmMode) => void;
  onDisarm: () => void;
  // Sets the alarm off on purpose (SOS). Runs only after the confirmation
  // below, then through the same flow, so a panel code is still asked for.
  onTrigger?: () => void;
};

const MODE_LABEL_KEYS: Record<AlarmMode, TranslationKey> = {
  home: 'detail.alarm.mode.home',
  away: 'detail.alarm.mode.away',
  night: 'detail.alarm.mode.night',
  vacation: 'detail.alarm.mode.vacation',
  custom_bypass: 'detail.alarm.mode.custom_bypass',
};

const MODE_ICONS: Record<AlarmMode, LucideIcon> = {
  home: House,
  away: Shield,
  night: Moon,
  vacation: Plane,
  custom_bypass: ShieldPlus,
};

function stateLook(state: string, isTransitioning: boolean): { icon: LucideIcon; tone: TileTone } {
  if (state === 'triggered') return { icon: Siren, tone: 'warning' };
  if (isTransitioning) return { icon: LoaderCircle, tone: 'cool' };
  if (state === 'disarmed') return { icon: ShieldOff, tone: 'off' };
  if (state.startsWith('armed_')) return { icon: ShieldCheck, tone: 'power' };
  return { icon: Shield, tone: 'off' };
}

export function AlarmDetail({
  entity,
  commands,
  activity,
}: {
  entity: MockEntityState;
  commands: AlarmCommands;
  // Who armed and disarmed it lately, from Home Assistant's logbook.
  activity?: DetailActivity;
}) {
  const { t } = useI18n();
  const alarm = describeAlarm(entity);
  const look = stateLook(alarm.state, alarm.isTransitioning);
  const caption = alarm.isTriggered
    ? t('detail.alarm.triggeredHint')
    : alarm.hintKey
      ? t(alarm.hintKey)
      : alarm.changedBy
        ? t('detail.security.changedBy', { name: alarm.changedBy })
        : undefined;

  return (
    <>
      {/* Going off, it comes first, in red, announced; Disarm right under it. */}
      <SecurityState
        icon={look.icon}
        tone={look.tone}
        spinning={alarm.isTransitioning}
        alert={alarm.isTriggered}
        danger={alarm.isTriggered}
        label={alarm.isTriggered ? t('detail.alarm.triggeredTitle') : t(alarm.stateKey)}
        caption={caption}
      />

      {alarm.canDisarm ? (
        <button
          type="button"
          className="cx-power-button"
          data-tone={alarm.isTriggered ? 'danger' : undefined}
          onClick={commands.onDisarm}
        >
          <ShieldOff size={18} aria-hidden="true" />
          {t('detail.alarm.disarm')}
        </button>
      ) : null}

      {alarm.modes.length > 0 ? (
        <DetailSection title={t('detail.alarm.arm')}>
          <div className="cx-sec-modes" role="group" aria-label={t('detail.alarm.arm')}>
            {alarm.modes.map((mode) => {
              const Icon = MODE_ICONS[mode];
              const label = t(MODE_LABEL_KEYS[mode]);
              const isActive = alarm.armedMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  className="cx-sec-mode"
                  aria-pressed={isActive}
                  aria-label={t('detail.alarm.armIn', { mode: label })}
                  // Arming the mode already on would only resend it.
                  disabled={!alarm.canArm || isActive}
                  onClick={() => commands.onArm(mode)}
                >
                  <Icon size={20} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        </DetailSection>
      ) : null}

      {alarm.supportsTrigger && commands.onTrigger ? (
        <SosButton enabled={alarm.canTrigger} onConfirm={commands.onTrigger} />
      ) : null}

      {activity ? <SecurityActivity activity={activity} /> : null}
    </>
  );
}

// Setting the alarm off by hand is two deliberate steps: the SOS button, then
// "Sound the alarm" in a confirmation that says what will happen. Cancel is
// focused first, so a second stray tap or Enter does nothing harmful.
function SosButton({ enabled, onConfirm }: { enabled: boolean; onConfirm: () => void }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();
  const textId = useId();
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const sosRef = useRef<HTMLButtonElement | null>(null);
  const reopenFocus = useRef(false);

  // Going off, arming or disarming meanwhile: the question no longer stands.
  useEffect(() => {
    if (!enabled) setConfirming(false);
  }, [enabled]);

  useEffect(() => {
    if (confirming) {
      cancelRef.current?.focus();
    } else if (reopenFocus.current) {
      reopenFocus.current = false;
      sosRef.current?.focus();
    }
  }, [confirming]);

  if (!confirming) {
    return (
      <button
        ref={sosRef}
        type="button"
        className="cx-secondary-button cx-sec-sos"
        disabled={!enabled}
        onClick={() => setConfirming(true)}
      >
        <Siren size={16} aria-hidden="true" />
        {t('detail.alarm.sos')}
      </button>
    );
  }

  return (
    <div className="cx-sec-confirm" role="group" aria-labelledby={titleId} aria-describedby={textId}>
      <p id={titleId} className="cx-sec-confirm__title">{t('detail.alarm.sosTitle')}</p>
      <p id={textId} className="cx-sec-confirm__text">{t('detail.alarm.sosText')}</p>
      <div className="cx-sec-confirm__actions">
        <button
          ref={cancelRef}
          type="button"
          className="cx-secondary-button"
          onClick={() => {
            reopenFocus.current = true;
            setConfirming(false);
          }}
        >
          {t('detail.alarm.sosCancel')}
        </button>
        <button
          type="button"
          className="cx-power-button"
          data-tone="danger"
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
        >
          <Siren size={18} aria-hidden="true" />
          {t('detail.alarm.sosConfirm')}
        </button>
      </div>
    </div>
  );
}
