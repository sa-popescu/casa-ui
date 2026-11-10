/**
 * The exit delay shown on the shield while the alarm arms: when it started,
 * how much of it is left, and when it is over.
 */
import { useEffect, useState } from 'react';
import type { HaEntityState } from '../../../types/ha';
import { resolveAlarmExitDelaySeconds } from './alarmExitDelay';
import { mapAlarmStateForShield } from './alarmVisuals';

export function useAlarmArmingDelay({
  haConnected,
  activeAlarmEntity,
  normalizedLiveAlarmState,
  isLiveAlarmTransitioning,
}: {
  haConnected: boolean;
  activeAlarmEntity: HaEntityState | undefined;
  normalizedLiveAlarmState: string;
  isLiveAlarmTransitioning: boolean;
}) {
  const [armingDelayTotalMs, setArmingDelayTotalMs] = useState(0);
  const [armingDelayEndAtMs, setArmingDelayEndAtMs] = useState<number | null>(null);
  const [armingDelayNowMs, setArmingDelayNowMs] = useState(() => Date.now());
  const [armingTargetState, setArmingTargetState] = useState<string | null>(null);

  const remainingDelayMs = armingDelayEndAtMs ? Math.max(0, armingDelayEndAtMs - armingDelayNowMs) : 0;
  const hasActiveArmingDelay = armingDelayTotalMs > 0 && remainingDelayMs > 0;
  const delayProgress = hasActiveArmingDelay ? Math.min(1, Math.max(0, 1 - remainingDelayMs / armingDelayTotalMs)) : 0;
  const delayRemainingSeconds = hasActiveArmingDelay ? Math.max(0, Math.ceil(remainingDelayMs / 1000)) : 0;

  useEffect(() => {
    if (!armingDelayEndAtMs || typeof window === 'undefined') return undefined;
    setArmingDelayNowMs(Date.now());
    const id = window.setInterval(() => setArmingDelayNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [armingDelayEndAtMs]);

  useEffect(() => {
    if (!armingDelayEndAtMs || remainingDelayMs > 0) return;
    setArmingDelayEndAtMs(null);
    setArmingDelayTotalMs(0);
    setArmingDelayNowMs(Date.now());
    setArmingTargetState(null);
  }, [armingDelayEndAtMs, remainingDelayMs, haConnected, armingTargetState]);

  useEffect(() => {
    if (!haConnected || !activeAlarmEntity || !['pending', 'arming'].includes(normalizedLiveAlarmState) || armingDelayEndAtMs) return;
    const secs = resolveAlarmExitDelaySeconds(activeAlarmEntity.rawAttributes);
    if (!secs) return;
    const now = Date.now();
    const totalMs = Math.max(1000, secs * 1000);
    setArmingDelayTotalMs(totalMs);
    setArmingDelayEndAtMs(now + totalMs);
    setArmingDelayNowMs(now);
  }, [haConnected, activeAlarmEntity, normalizedLiveAlarmState, armingDelayEndAtMs]);

  useEffect(() => {
    if (!haConnected || !activeAlarmEntity || isLiveAlarmTransitioning || (!armingDelayEndAtMs && !armingDelayTotalMs)) return;
    if (armingTargetState && mapAlarmStateForShield(normalizedLiveAlarmState, 'unavailable') !== armingTargetState) return;
    setArmingDelayEndAtMs(null);
    setArmingDelayTotalMs(0);
    setArmingDelayNowMs(Date.now());
    setArmingTargetState(null);
  }, [haConnected, activeAlarmEntity, isLiveAlarmTransitioning, armingDelayEndAtMs, armingDelayTotalMs, armingTargetState, normalizedLiveAlarmState]);

  return { hasActiveArmingDelay, delayProgress, delayRemainingSeconds, setArmingTargetState };
}
