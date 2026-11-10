import React, { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DetailActivity } from '../../../compact/detail/securityActivityModel';
import type { WeatherSettings } from '../../../compact/detail/WeatherSettingsSheet';
import type { useConsumptionConfig } from '../../../hooks/useConsumptionConfig';
import type { ConsumptionCardId } from '../../../services/consumptionTypes';
import type { HaArea } from '../../../services/haAreas';
import type { HaRegistryService, HaRegistrySnapshot } from '../../../services/haRegistryService';
import { useWeatherForecast } from '../../../hooks/useWeatherForecast';
import { GENERATED_SECTION_ID_PREFIX } from '../../../services/generator/generatedSections';
import { pickWeatherSection } from '../../../services/weatherEntityRanking';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import { parseVacuumMappedAreas } from '../../widgets/vacuumDeviceModel';
import { buildCompactDeviceCommands } from './compactDeviceCommands';
import {
  CardSettingsSheet,
  CompactDeviceSheet,
  CompactWeatherSheet,
  ConsumptionEditorSidebar,
  SecondaryWorkspaceLoading,
  WeatherSettingsSheet,
} from './mainBoardWorkspaces';
import { WithHaStates } from './storeViews';
import type { HaApiCaller } from './useAdminGuards';
import type { DeviceCommands } from './useDeviceCommands';

/**
 * Device details and settings are sheets over whatever page opened them: a
 * Home or Rooms tile, a player on Media, a camera on Security, an entry in
 * Activity, a toast, the search.
 */
export function MainBoardSheets({
  selectedWidget,
  showDeviceDetail,
  cardSettingsWidget,
  sections,
  areas,
  registries,
  registryService,
  canManageRooms,
  isHaConnected,
  callHaApi,
  callHaService,
  commands,
  storedLockCode,
  cameraPtzEntityIds,
  sensorHistoryByEntity,
  detailActivity,
  onCloseDetail,
  onUpdateWidget,
  onRenameCard,
  isWeatherDetailOpen,
  onCloseWeatherDetail,
  isWeatherSettingsOpen,
  onCloseWeatherSettings,
  onUpdateWeatherSettings,
  consumptionSheet,
}: {
  selectedWidget: Widget | null;
  showDeviceDetail: boolean;
  cardSettingsWidget: Widget | null;
  sections: DashboardSection[];
  areas: HaArea[];
  registries: HaRegistrySnapshot;
  registryService: HaRegistryService;
  canManageRooms: boolean;
  isHaConnected: boolean;
  callHaApi: HaApiCaller;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  commands: DeviceCommands;
  storedLockCode: string | undefined;
  cameraPtzEntityIds: string[];
  sensorHistoryByEntity: Record<string, number[]>;
  detailActivity: DetailActivity | undefined;
  onCloseDetail: () => void;
  onUpdateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  // A card that carries its own title follows the device's new name.
  onRenameCard: (widgetId: string, title: string) => void;
  isWeatherDetailOpen: boolean;
  onCloseWeatherDetail: () => void;
  isWeatherSettingsOpen: boolean;
  onCloseWeatherSettings: () => void;
  onUpdateWeatherSettings: (patch: WeatherSettings) => void;
  consumptionSheet: {
    open: boolean;
    selectedCardId: ConsumptionCardId | null;
    setSelectedCardId: (cardId: ConsumptionCardId | null) => void;
    consumption: ReturnType<typeof useConsumptionConfig>;
  };
}) {
  const { t, locale } = useI18n();
  const { entities: entityRegistry, devices: deviceRegistry } = registries;

  // The weather settings' section, and the entity and forecasts Home's
  // weather chip reads too (both pick through pickWeatherEntityId).
  const weatherSection = useMemo(() => pickWeatherSection(sections), [sections]);
  const weather = useWeatherForecast({
    preferredEntityId: weatherSection?.weatherEntityId?.trim() || undefined,
    isConnected: isHaConnected,
    callApi: callHaApi,
  });

  // The room a card sits in on Home, by its section.
  const detailRoomName = (() => {
    const section = selectedWidget?.parentSectionId
      ? sections.find((candidate) => candidate.id === selectedWidget.parentSectionId)
      : undefined;
    if (!section) return undefined;
    if (section.title?.trim()) return section.title.trim();
    const areaId = section.id.startsWith(GENERATED_SECTION_ID_PREFIX)
      ? section.id.slice(GENERATED_SECTION_ID_PREFIX.length)
      : null;
    return areas.find((area) => area.area_id === areaId)?.name;
  })();

  // The rooms a vacuum's map knows (its area mapping in the entity registry),
  // for cleaning a few of them from its detail.
  const vacuumAreaOptions = useMemo(() => {
    if (selectedWidget?.kind !== 'vacuum') return [];
    const entityId = selectedWidget.entityId.trim().toLowerCase();
    const entry = entityRegistry.find((candidate) => candidate.entityId.toLowerCase() === entityId);
    return parseVacuumMappedAreas(entry?.options, new Map(areas.map((area) => [area.area_id, area.name])));
  }, [areas, entityRegistry, selectedWidget?.entityId, selectedWidget?.kind]);

  // The room a device is in, as Home Assistant resolves it: the entity's own
  // area, otherwise its device's.
  const resolveEntityAreaId = (entityId: string) => {
    const entry = entityRegistry.find((candidate) => candidate.entityId === entityId);
    if (entry?.areaId) return entry.areaId;
    const device = entry?.deviceId ? deviceRegistry.find((candidate) => candidate.id === entry.deviceId) : undefined;
    return device?.areaId ?? null;
  };

  // Moves a device to a room the way the Rooms page does: the whole device
  // when there is one, and the entity itself when it had its own room or has
  // no device. The registries are updated in place once Home Assistant agrees.
  const assignEntityArea = async (entityId: string, areaId: string | null) => {
    const entry = entityRegistry.find((candidate) => candidate.entityId === entityId);
    if (!entry) return false;
    try {
      if (entry.deviceId) {
        const deviceResult = await callHaApi({ type: 'config/device_registry/update', device_id: entry.deviceId, area_id: areaId });
        if (deviceResult === null) return false;
        registryService.patchRow('device', entry.deviceId, { area_id: areaId });
      }
      if (!entry.deviceId || entry.areaId) {
        const entityResult = await callHaApi({ type: 'config/entity_registry/update', entity_id: entityId, area_id: areaId });
        if (entityResult === null) return false;
        registryService.patchRow('entity', entityId, { area_id: areaId });
      }
      return true;
    } catch (error) {
      console.warn('[CasaUI:detail] room change failed', error);
      return false;
    }
  };

  // Renames the entity in Home Assistant's registry, which every dashboard
  // and voice assistant then follows.
  const renameEntity = async (entityId: string, name: string) => {
    try {
      const result = await callHaApi({ type: 'config/entity_registry/update', entity_id: entityId, name });
      if (result === null) return false;
      registryService.patchRow('entity', entityId, { name });
      // The card on Home may carry a title of its own, which would hide the
      // new name: it is renamed with the device.
      if (selectedWidget && selectedWidget.entityId === entityId && selectedWidget.title && !selectedWidget.id.startsWith('transient:')) {
        onRenameCard(selectedWidget.id, name);
      }
      return true;
    } catch (error) {
      console.warn('[CasaUI:detail] rename failed', error);
      return false;
    }
  };

  return (
    // The sheets load on first use; they are preloaded once the first page
    // is up (MainBoard), so this fallback is seldom seen.
    <React.Suspense fallback={null}>
      {showDeviceDetail && selectedWidget ? (
        <WithHaStates>
          {(states) => (
            <CompactDeviceSheet
              widget={selectedWidget}
              roomName={detailRoomName}
              states={states}
              entityRegistry={entityRegistry}
              deviceRegistry={deviceRegistry}
              commands={buildCompactDeviceCommands({
                widget: selectedWidget,
                commands,
                callHaService,
                vacuumAreas: vacuumAreaOptions,
                storedLockCode,
                cameraPtzEntityIds,
              })}
              onClose={onCloseDetail}
              history={sensorHistoryByEntity[selectedWidget.entityId]}
              consumptionHistory={
                selectedWidget.switchConsumptionEntityId
                  ? sensorHistoryByEntity[selectedWidget.switchConsumptionEntityId.trim()]
                  : undefined
              }
              activity={detailActivity}
              callApi={isHaConnected ? callHaApi : undefined}
              areas={areas}
              room={
                canManageRooms && entityRegistry.some((entry) => entry.entityId === selectedWidget.entityId)
                  ? {
                      areaId: resolveEntityAreaId(selectedWidget.entityId),
                      options: [...areas]
                        .sort((first, second) => first.name.localeCompare(second.name, locale))
                        .map((area) => ({ id: area.area_id, name: area.name })),
                      onChange: (areaId) => assignEntityArea(selectedWidget.entityId, areaId),
                    }
                  : undefined
              }
              onRename={
                canManageRooms && entityRegistry.some((entry) => entry.entityId === selectedWidget.entityId)
                  ? (name) => renameEntity(selectedWidget.entityId, name)
                  : undefined
              }
            />
          )}
        </WithHaStates>
      ) : null}

      {isWeatherDetailOpen ? (
        <WithHaStates>
          {(states) => (
            <CompactWeatherSheet
              open
              onClose={onCloseWeatherDetail}
              entityId={weather.entityId}
              // The entity the weather settings chose, so the sheet can say
              // when another one stands in for it.
              preferredEntityId={weatherSection?.weatherEntityId}
              states={states}
              forecasts={weather.forecastsByType}
              preferredKind={weatherSection?.weatherForecastType ?? 'daily'}
              unit={weatherSection?.weatherUnit}
              forecastDays={weatherSection?.weatherForecastDays}
              connected={isHaConnected}
            />
          )}
        </WithHaStates>
      ) : null}

      {cardSettingsWidget ? (
        <WithHaStates>
          {(states) => (
            <CardSettingsSheet
              widget={cardSettingsWidget}
              states={states}
              onUpdateWidget={onUpdateWidget}
              onClose={onCloseDetail}
            />
          )}
        </WithHaStates>
      ) : null}

      {isWeatherSettingsOpen ? (
        <WithHaStates>
          {(states) => (
            <WeatherSettingsSheet
              section={weatherSection}
              resolvedEntityId={weather.entityId}
              states={states}
              onChange={onUpdateWeatherSettings}
              onClose={onCloseWeatherSettings}
            />
          )}
        </WithHaStates>
      ) : null}

      {consumptionSheet.open && consumptionSheet.selectedCardId ? (
        <React.Suspense fallback={<SecondaryWorkspaceLoading label={t('consumption.config.loading')} overlay />}>
          <WithHaStates raw>
            {(states) => (
              <ConsumptionEditorSidebar
                selectedCardId={consumptionSheet.selectedCardId}
                onSelectCard={consumptionSheet.setSelectedCardId}
                config={consumptionSheet.consumption.config}
                haEntityIds={Object.keys(states)}
                haConnected={isHaConnected}
                onUpdateConfigField={consumptionSheet.consumption.updateConfigField}
                onUpdateApplianceField={consumptionSheet.consumption.updateApplianceField}
                onAddAppliance={consumptionSheet.consumption.addAppliance}
                onRemoveAppliance={consumptionSheet.consumption.removeAppliance}
                onResetConfig={consumptionSheet.consumption.resetConfig}
                variant="sheet"
                onClose={() => consumptionSheet.setSelectedCardId(null)}
              />
            )}
          </WithHaStates>
        </React.Suspense>
      ) : null}
    </React.Suspense>
  );
}

