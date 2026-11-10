/**
 * What the page knows about alarm commands: whether one may be sent, the one
 * waiting for Home Assistant to confirm it, the line of feedback under the
 * picker, and the SOS waiting for its confirmation.
 *
 * It also drops everything in progress the moment the alarm panel stops
 * answering, so no confirmation dialog outlives the panel it was for.
 */
import { useEffect, useRef, useState } from 'react';
import type { HaServiceCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityState } from '../../../types/ha';
import { resolveAlarmStateLabel } from './alarmModes';
import type { AlarmAuthSession } from './useAlarmAuthSession';

export type AlarmCommandFeedback = { kind: string; text: string };

export type PendingAlarmCommand = { id: string; targetState: string; expiresAt: number };

// The command feedback banner is matched by kind rather than by its rendered
// text, so clearing and auto-dismiss keep working in every language.
const EMPTY_COMMAND_FEEDBACK: AlarmCommandFeedback = Object.freeze({ kind: '', text: '' });

export function useAlarmCommandState({
  haConnected,
  activeAlarmEntity,
  alarmEntityAvailable,
  normalizedLiveAlarmState,
  isLiveAlarmTransitioning,
  resolvedShieldState,
  hasActiveArmingDelay,
  effectiveSecurityEditMode,
  selectedAlarmEntityId,
  onCallService,
  auth,
}: {
  haConnected: boolean;
  activeAlarmEntity: HaEntityState | undefined;
  alarmEntityAvailable: boolean;
  normalizedLiveAlarmState: string;
  isLiveAlarmTransitioning: boolean;
  resolvedShieldState: string;
  hasActiveArmingDelay: boolean;
  effectiveSecurityEditMode: boolean;
  selectedAlarmEntityId: string | undefined;
  onCallService: HaServiceCaller | undefined;
  auth: AlarmAuthSession;
}) {
  const { t } = useI18n();
  const {
    authSessionActiveRef,
    setIsAuthModalOpen,
    setPendingAlarmState,
    setAuthPinInput,
    setAuthError,
    setIsAuthBusy,
  } = auth;
  const [pendingCommand, setPendingCommand] = useState<PendingAlarmCommand | null>(null);
  const [commandFeedback, setCommandFeedback] = useState(EMPTY_COMMAND_FEEDBACK);
  const [dangerActionState, setDangerActionState] = useState<string | null>(null);
  const alarmCommandContextRef = useRef<{ available: boolean; entityId: string | undefined }>({ available: false, entityId: '' });

  const alarmCommandsAvailable = !effectiveSecurityEditMode && alarmEntityAvailable && typeof onCallService === 'function';
  alarmCommandContextRef.current = { available: alarmCommandsAvailable, entityId: selectedAlarmEntityId };

  const isAlarmTransitioning = (haConnected && activeAlarmEntity && isLiveAlarmTransitioning) || resolvedShieldState === 'pending' || hasActiveArmingDelay || Boolean(pendingCommand);

  useEffect(() => {
    if (!pendingCommand) return undefined;
    if (normalizedLiveAlarmState === pendingCommand.targetState) {
      const confirmedLabel = resolveAlarmStateLabel(pendingCommand.targetState, t);
      setPendingCommand(null);
      setCommandFeedback({
        kind: 'stateConfirmed',
        text: t('security.feedback.stateConfirmed', { state: confirmedLabel }),
      });
      return undefined;
    }
    if (['pending', 'arming', 'disarming'].includes(normalizedLiveAlarmState)) {
      setPendingCommand(null);
      setCommandFeedback({
        kind: 'transitionConfirmed',
        text: t('security.feedback.transitionConfirmed'),
      });
      return undefined;
    }

    const remainingMs = Math.max(0, pendingCommand.expiresAt - Date.now());
    const timeoutId = window.setTimeout(() => {
      setPendingCommand(null);
      setCommandFeedback({ kind: 'notConfirmed', text: t('security.feedback.notConfirmed') });
    }, remainingMs);
    return () => window.clearTimeout(timeoutId);
  }, [normalizedLiveAlarmState, pendingCommand, t]);

  useEffect(() => {
    if (alarmEntityAvailable) {
      setCommandFeedback((current) => (current.kind === 'controlsUnavailable' ? EMPTY_COMMAND_FEEDBACK : current));
      return;
    }
    authSessionActiveRef.current = false;
    setPendingCommand(null);
    setDangerActionState(null);
    setIsAuthModalOpen(false);
    setPendingAlarmState(null);
    setAuthPinInput('');
    setAuthError('');
    setIsAuthBusy(false);
    setCommandFeedback({ kind: 'controlsUnavailable', text: t('security.feedback.controlsUnavailable') });
    // The session's setters and its ref never change, so the effect still runs
    // only when the panel's availability or the language does.
  }, [
    alarmEntityAvailable,
    t,
    authSessionActiveRef,
    setIsAuthModalOpen,
    setPendingAlarmState,
    setAuthPinInput,
    setAuthError,
    setIsAuthBusy,
  ]);

  useEffect(() => {
    if (commandFeedback.kind !== 'stateConfirmed' && commandFeedback.kind !== 'transitionConfirmed') return undefined;
    const timeoutId = window.setTimeout(() => setCommandFeedback(EMPTY_COMMAND_FEEDBACK), 2800);
    return () => window.clearTimeout(timeoutId);
  }, [commandFeedback]);

  return {
    pendingCommand,
    setPendingCommand,
    commandFeedback,
    setCommandFeedback,
    dangerActionState,
    setDangerActionState,
    alarmCommandContextRef,
    alarmCommandsAvailable,
    isAlarmTransitioning,
  };
}

export type AlarmCommandState = ReturnType<typeof useAlarmCommandState>;
