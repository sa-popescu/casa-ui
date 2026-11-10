// Manual runs of a zone: the command that opens or closes its entity and the
// wait for Home Assistant to confirm it, the timer that closes the zone when
// its minutes are over, the clock that counts a run down, and the length of
// the next manual run.

import React from 'react';
import {
  isEntityOnState,
  isEntityUnavailableState,
  normalizeEntityId,
  toNumberOrUndefined,
} from '../../components/apps/irrigation/irrigationValueReaders';
import type {
  IrrigationConfig,
  IrrigationManualSession,
  IrrigationNotify,
  IrrigationStates,
  IrrigationZoneView,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import type { HaServiceCaller } from '../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../i18n/I18nProvider';
import { clamp } from '../../utils/values';

export function useIrrigationManualRuns({
  irrigationConfig,
  setIrrigationConfig,
  setZoneEnabled,
  haConnected,
  haStates,
  rainSensorEnabled,
  rainSensorActive,
  rainSensorUnavailable,
  onCallService,
  onNotify,
}: {
  irrigationConfig: IrrigationConfig;
  setIrrigationConfig: React.Dispatch<React.SetStateAction<IrrigationConfig>>;
  setZoneEnabled: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  haConnected: boolean;
  haStates: IrrigationStates;
  rainSensorEnabled: boolean;
  rainSensorActive: boolean;
  rainSensorUnavailable: boolean;
  onCallService: HaServiceCaller | undefined;
  onNotify: IrrigationNotify | undefined;
}) {
  const { t } = useI18n();
  const [manualZoneSessions, setManualZoneSessions] = React.useState<Record<string, IrrigationManualSession>>({});
  const [manualNowTs, setManualNowTs] = React.useState(() => Date.now());
  const [zoneCommandPending, setZoneCommandPending] = React.useState<Record<string, boolean>>({});
  const manualZoneTimeoutsRef = React.useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const haStatesRef = React.useRef(haStates);

  React.useEffect(() => {
    haStatesRef.current = haStates;
  }, [haStates]);

  React.useEffect(() => {
    const activeZoneIds = new Set(irrigationConfig.zones.map((zone) => zone.id));
    Object.keys(manualZoneTimeoutsRef.current).forEach((zoneId) => {
      if (activeZoneIds.has(zoneId)) {
        return;
      }
      clearTimeout(manualZoneTimeoutsRef.current[zoneId]);
      delete manualZoneTimeoutsRef.current[zoneId];
    });

    setManualZoneSessions((current) => {
      const next: Record<string, IrrigationManualSession> = {};
      Object.entries(current).forEach(([zoneId, session]) => {
        if (activeZoneIds.has(zoneId)) {
          next[zoneId] = session;
        }
      });
      return next;
    });
  }, [irrigationConfig.zones]);

  React.useEffect(
    () => () => {
      Object.values(manualZoneTimeoutsRef.current).forEach((timeoutId) => {
        clearTimeout(timeoutId);
      });
      manualZoneTimeoutsRef.current = {};
    },
    [],
  );

  React.useEffect(() => {
    if (Object.keys(manualZoneSessions).length === 0) {
      return;
    }
    const intervalId = window.setInterval(() => {
      setManualNowTs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [manualZoneSessions]);

  const updateZoneManualDuration = (zoneId: string, value: unknown) => {
    const parsedValue = toNumberOrUndefined(value);
    const nextDurationMin = clamp(
      Math.round(parsedValue ?? 10),
      1,
      irrigationConfig.maximumManualDurationMin,
    );

    setIrrigationConfig((current) => ({
      ...current,
      zones: current.zones.map((zone) =>
        zone.id === zoneId
          ? {
              ...zone,
              manualDurationMin: nextDurationMin,
            }
          : zone,
      ),
    }));
  };

  const waitForZoneStateConfirmation = async (entityId: string, shouldTurnOn: boolean, timeoutMs = 6000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const entity = haStatesRef.current?.[entityId];
      if (entity && !isEntityUnavailableState(entity.state) && isEntityOnState(entity.state) === shouldTurnOn) {
        return true;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
    return false;
  };

  const setZonePowerState = async (zone: IrrigationZoneView, shouldTurnOn: boolean) => {
    const entityId = normalizeEntityId(zone.entityId);
    if (!entityId) return false;

    if (!haConnected || typeof onCallService !== 'function') {
      if (typeof onNotify === 'function') {
        onNotify('alert', t('irrigation.notify.offline'));
      }
      return false;
    }

    setZoneCommandPending((current) => ({ ...current, [zone.id]: true }));
    try {
      const domain = entityId.split('.')[0];
      let ok = false;

      if (domain === 'switch' || domain === 'input_boolean') {
        ok = await onCallService(domain, shouldTurnOn ? 'turn_on' : 'turn_off', {
          entity_id: entityId,
        });
      } else if (domain === 'valve') {
        ok = await onCallService('valve', shouldTurnOn ? 'open_valve' : 'close_valve', {
          entity_id: entityId,
        });
      } else {
        ok = await onCallService('homeassistant', shouldTurnOn ? 'turn_on' : 'turn_off', {
          entity_id: entityId,
        });
      }

      if (!ok) {
        if (typeof onNotify === 'function') onNotify('alert', t('irrigation.notify.commandRejected'));
        return false;
      }

      const confirmed = await waitForZoneStateConfirmation(entityId, shouldTurnOn);
      if (!confirmed) {
        if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.unconfirmed'));
        return false;
      }
      setZoneEnabled((current) => ({ ...current, [zone.id]: shouldTurnOn }));
      return true;
    } finally {
      setZoneCommandPending((current) => ({ ...current, [zone.id]: false }));
    }
  };

  const clearManualSession = (zoneId: string) => {
    const timeoutId = manualZoneTimeoutsRef.current[zoneId];
    if (timeoutId) {
      clearTimeout(timeoutId);
      delete manualZoneTimeoutsRef.current[zoneId];
    }

    setManualZoneSessions((current) => {
      if (!Object.prototype.hasOwnProperty.call(current, zoneId)) {
        return current;
      }
      const next = { ...current };
      delete next[zoneId];
      return next;
    });
  };

  const stopZoneManualMode = async (zone: IrrigationZoneView) => {
    clearManualSession(zone.id);
    await setZonePowerState(zone, false);
    setManualNowTs(Date.now());
  };

  const startZoneManualMode = async (zone: IrrigationZoneView) => {
    if (zone.status === 'alert') {
      return;
    }
    if (!normalizeEntityId(zone.entityId)) {
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.notify.incomplete'));
      }
      return;
    }

    if (rainSensorEnabled && rainSensorActive) {
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.raining'));
      return;
    }
    if (rainSensorEnabled && rainSensorUnavailable && irrigationConfig.blockOnRainSensorUnavailable) {
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.rainBlocked'));
      return;
    }

    const durationMin = clamp(
      Math.round(toNumberOrUndefined(zone.manualDurationMin) ?? 10),
      1,
      irrigationConfig.maximumManualDurationMin,
    );
    const durationMs = durationMin * 60 * 1000;
    const startedAt = Date.now();
    const endAt = startedAt + durationMs;

    const started = await setZonePowerState(zone, true);
    if (!started) return;
    clearManualSession(zone.id);

    setManualZoneSessions((current) => ({
      ...current,
      [zone.id]: {
        startedAt,
        endAt,
      },
    }));

    manualZoneTimeoutsRef.current[zone.id] = setTimeout(async () => {
      await setZonePowerState(zone, false);
      setManualZoneSessions((current) => {
        if (!Object.prototype.hasOwnProperty.call(current, zone.id)) {
          return current;
        }
        const next = { ...current };
        delete next[zone.id];
        return next;
      });
      delete manualZoneTimeoutsRef.current[zone.id];
      setManualNowTs(Date.now());
    }, durationMs);

    setManualNowTs(Date.now());
  };

  return {
    manualZoneSessions,
    manualNowTs,
    zoneCommandPending,
    updateZoneManualDuration,
    startZoneManualMode,
    stopZoneManualMode,
  };
}
