import { useCallback, useEffect, useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { useHomeAssistantStartup, useNowTick } from '../../../hooks/useStateDuration';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { binaryHealth } from '../systemSensors/binaryHealth';
import { BatteriesSection } from './BatteriesSection';
import { HealthSummaryStrip } from './HealthSummaryStrip';
import { buildHouseHealthReport } from './model/houseHealthReport';
import type { HealthArea } from './model/healthTypes';
import { HealthNote } from './HouseHealthParts';
import {
  refreshConfigEntries,
  useConfigEntriesSnapshot,
  useRecoveryHistory,
  useZhaDevices,
  type HealthApiCaller,
} from './houseHealthSources';
import { UnavailableSection } from './UnavailableSection';
import { UpdatesSection } from './UpdatesSection';
import { ZigbeeSection } from './ZigbeeSection';
import './houseHealth.css';

export type HouseHealthPageProps = {
  connected: boolean;
  states: HaEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  areas: HealthArea[];
  callApi?: HealthApiCaller | null;
  /** A Home Assistant administrator, the only one it answers zha/devices for. */
  isHaAdmin: boolean;
  /** manage_system_maintenance: the Updates window with its install actions. */
  canManageUpdates: boolean;
  onOpenUpdates: () => void;
  onOpenDevice: (deviceId: string) => void;
};

/**
 * Settings › My home › House health: what in the house needs attention, from
 * the states, the registries, the integration entries and the Zigbee network.
 */
export default function HouseHealthPage({
  connected,
  states,
  entityRegistry,
  deviceRegistry,
  areas,
  callApi,
  isHaAdmin,
  canManageUpdates,
  onOpenUpdates,
  onOpenDevice,
}: HouseHealthPageProps) {
  const { t } = useI18n();
  const now = useNowTick();
  const startup = useHomeAssistantStartup(states);
  const configEntries = useConfigEntriesSnapshot();

  // Fresh when the page opens; the shell keeps it current afterwards.
  useEffect(() => {
    void refreshConfigEntries(callApi, { connected, maxAgeMs: 30_000 });
  }, [callApi, connected]);
  const retryIntegrations = useCallback(() => {
    void refreshConfigEntries(callApi, { connected });
  }, [callApi, connected]);

  // ZHA is there when an entry says so, or, without the list, when its
  // entities are in the registry. Nobody is asked about a network the house
  // does not have: Home Assistant logs every command it does not know.
  const zhaInstalled = configEntries.entries
    ? configEntries.entries.some((entry) => entry.domain === 'zha' && !entry.disabledBy)
    : entityRegistry.some((entry) => entry.platform === 'zha');
  const zha = useZhaDevices({ connected, callApi, allowed: isHaAdmin, enabled: zhaInstalled });

  const report = useMemo(
    () =>
      buildHouseHealthReport({
        states,
        entityRegistry,
        deviceRegistry,
        areas,
        configEntries: configEntries.entries,
        zhaDevices: zha.devices,
        now,
        startup,
      }),
    [areas, configEntries.entries, deviceRegistry, entityRegistry, now, startup, states, zha.devices],
  );

  const recovery = report.recovery;
  const historyEntityIds = useMemo(
    () => [recovery?.coordinatorEntityId, recovery?.lastResetEntityId].filter((id): id is string => Boolean(id)),
    [recovery?.coordinatorEntityId, recovery?.lastResetEntityId],
  );
  const history = useRecoveryHistory({ connected, callApi, entityIds: historyEntityIds });
  const coordinatorEntityId = recovery?.coordinatorEntityId;
  const coordinatorEntity = coordinatorEntityId ? states[coordinatorEntityId] : undefined;
  // What "on" means for this sensor (down, or connected) is read from the
  // sensor itself, the way the System page reads it.
  const interpretCoordinatorState = useCallback(
    (state: string) =>
      coordinatorEntityId && coordinatorEntity
        ? binaryHealth({ entityId: coordinatorEntityId, entity: { ...coordinatorEntity, state } })
        : ('unknown' as const),
    [coordinatorEntity, coordinatorEntityId],
  );

  return (
    <div className="cx-health">
      {!connected ? <HealthNote tone="warning">{t('houseHealth.offline')}</HealthNote> : null}
      <HealthSummaryStrip report={report} />
      <BatteriesSection rows={report.batteries} now={now} />
      <UnavailableSection
        report={report.unavailable}
        integrationsStatus={configEntries.status}
        now={now}
        onRetryIntegrations={retryIntegrations}
        onOpenDevice={onOpenDevice}
      />
      {zhaInstalled || recovery ? (
        <ZigbeeSection
          zigbee={report.zigbee}
          status={zha.status}
          showNetwork={zhaInstalled}
          recovery={recovery}
          history={history}
          interpretCoordinatorState={interpretCoordinatorState}
          now={now}
          onRetry={() => void zha.refresh()}
          onOpenDevice={onOpenDevice}
        />
      ) : null}
      <UpdatesSection updates={report.updates} canManage={canManageUpdates} onOpenUpdates={onOpenUpdates} />
    </div>
  );
}
