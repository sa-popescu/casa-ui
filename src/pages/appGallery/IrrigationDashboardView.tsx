// The Irrigation app's workspace: its shell with the menu, the two settings
// pages, and the board with the overview, the zones, the calendar and the
// consumption. State lives in the hooks beside this file, and what the pages
// show is worked out in the plain modules under components/apps/irrigation.

import React from 'react';
import { Sprout } from 'lucide-react';
import AppWorkspaceShell from '../../components/apps/AppWorkspaceShell';
import IrrigationConfigurationPage from '../../components/apps/irrigation/IrrigationConfigurationPage';
import IrrigationZonesManagementPage from '../../components/apps/irrigation/IrrigationZonesManagementPage';
import { buildIrrigationState } from '../../components/apps/irrigation/irrigationAutomation';
import { buildIrrigationConsumptionSummary } from '../../components/apps/irrigation/irrigationConsumptionSummary';
import { buildIrrigationOverviewReadings } from '../../components/apps/irrigation/irrigationOverviewReadings';
import { buildIrrigationRainSummary } from '../../components/apps/irrigation/irrigationRainSummary';
import { IRRIGATION_WORKSPACE_NAVIGATION } from '../../components/apps/irrigation/irrigationRoutes';
import type {
  IrrigationConfigurationStatus,
  IrrigationWorkspaceProps,
  IrrigationZone,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { resolveIrrigationMasterState } from '../../components/apps/irrigation/irrigationZoneViews';
import { ZoneConfigModal } from '../../components/apps/irrigation/ZoneConfigModal';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { IrrigationOverviewCards } from './IrrigationOverviewCards';
import { IrrigationSectionHeaders } from './IrrigationSectionHeaders';
import { IrrigationUsageSection } from './IrrigationUsageSection';
import { IrrigationWorkspaceBoard } from './IrrigationWorkspaceBoard';
import { IrrigationZonesSection } from './IrrigationZonesSection';
import { navigateTo } from './navigateTo';
import { useIrrigationAutomations } from './useIrrigationAutomations';
import { useIrrigationConfigurationState } from './useIrrigationConfigurationState';
import { useIrrigationConfigurationSync } from './useIrrigationConfigurationSync';
import { useIrrigationConsumptionHistory } from './useIrrigationConsumptionHistory';
import { useIrrigationDraftEditing } from './useIrrigationDraftEditing';
import { useIrrigationEntityOptions } from './useIrrigationEntityOptions';
import { useIrrigationManualRuns } from './useIrrigationManualRuns';
import { useIrrigationSection } from './useIrrigationSection';
import { useIrrigationZoneEnabled } from './useIrrigationZoneEnabled';
import { useIrrigationZonePrograms } from './useIrrigationZonePrograms';
import { useIrrigationZoneViews } from './useIrrigationZoneViews';

/**
 * The status as the two settings pages take it. Home Assistant can also
 * refuse a load or a save with 'unauthorized', which their status type does
 * not list; it is passed on to them as it always was.
 */
type SettingsPageStatus = Exclude<IrrigationConfigurationStatus, 'unauthorized'>;

export function IrrigationDashboardView({
  canConfigureApps = false,
  currentUserId = null,
  haConnected = false,
  haStates = {},
  haEntityIds = [],
  haUrl = '',
  haToken = '',
  onCallService,
  onCallApi,
  onCallRest,
  onNotify,
  navigationRoute = '',
  onNavigate = navigateTo,
  fetchHistoryFallback,
}: IrrigationWorkspaceProps) {
  const { locale, t } = useI18n();
  // The hooks are called in the order their effects have always run in.
  const { activeWorkspaceSection, irrigationProgressRootRef, handleWorkspaceNavigation } = useIrrigationSection({
    canConfigureApps,
    navigationRoute,
    onNavigate,
  });
  const configurationState = useIrrigationConfigurationState(haConnected);
  const {
    irrigationConfig,
    setIrrigationConfig,
    irrigationConfigurationDraft,
    setIrrigationConfigurationDraft,
    configurationStatus,
    configurationRevision,
    hasUnsavedConfigurationChanges,
  } = configurationState;
  const resolveConfiguredZoneName = React.useCallback(
    (zone: IrrigationZone, index: number) => zone?.name?.trim() || t('irrigation.summary.zoneNumber', { count: index + 1 }),
    [t],
  );
  const { consumptionPeriod, setConsumptionPeriod, consumptionHistory } = useIrrigationConsumptionHistory({
    activeWorkspaceSection,
    irrigationConfig,
    haConnected,
    haStates,
    haUrl,
    haToken,
    onCallApi,
    fetchHistoryFallback,
  });
  const { saveSharedIrrigationConfiguration } = useIrrigationConfigurationSync({
    state: configurationState,
    canConfigureApps,
    currentUserId,
    haConnected,
    haStates,
    onCallApi,
    onNotify,
  });
  const { zoneEnabled, setZoneEnabled } = useIrrigationZoneEnabled(irrigationConfig.zones);
  const { binarySensorOptions, weatherOptions, sensorOptions, zoneEntityOptions } = useIrrigationEntityOptions(haEntityIds);
  const irrigationState = React.useMemo(
    () => buildIrrigationState(irrigationConfig),
    [irrigationConfig],
  );

  const rain = buildIrrigationRainSummary({ irrigationConfig, haStates, locale, t });
  const { rainSensorEntityId, rainSensorEnabled, rainSensorUnavailable, rainSensorActive } = rain;
  const readings = buildIrrigationOverviewReadings({ irrigationConfig, haStates, t });
  const consumptionSummary = buildIrrigationConsumptionSummary({
    irrigationConfig,
    haStates,
    consumptionHistory,
    consumptionPeriod,
    resolveConfiguredZoneName,
    t,
  });

  const { isRainSensorSyncing, saveZoneAutomation, handleRainSensorToggle } = useIrrigationAutomations({
    irrigationConfig,
    setIrrigationConfig,
    irrigationState,
    rainSensorEnabled,
    haConnected,
    onCallRest,
    onNotify,
  });
  const programs = useIrrigationZonePrograms({
    irrigationConfig,
    setIrrigationConfig,
    irrigationState,
    saveZoneAutomation,
    onNotify,
  });
  const manualRuns = useIrrigationManualRuns({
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
  });
  const { zones, calendarZones, overviewNextCycleLabel, overviewScheduleItems } = useIrrigationZoneViews({
    irrigationConfig,
    haConnected,
    haStates,
    manualNowTs: manualRuns.manualNowTs,
    manualZoneSessions: manualRuns.manualZoneSessions,
    zoneCommandPending: manualRuns.zoneCommandPending,
    zoneEnabled,
    resolveConfiguredZoneName,
  });
  const draft = useIrrigationDraftEditing(setIrrigationConfigurationDraft);

  const { runningZones, masterIsRunning, masterIsKnown, masterTitle } = resolveIrrigationMasterState(zones, t);

  // One button, and it does what it says: stop every zone that is running. It
  // is only there while something runs. Starting stays on the zones: opening
  // every valve at once can ask for more water than the supply delivers.
  const handleMasterPrimaryAction = async () => {
    if (!masterIsRunning) return;
    await Promise.all(runningZones.map((zone) => manualRuns.stopZoneManualMode(zone)));
  };

  const workspaceNavigationItems = (canConfigureApps
    ? IRRIGATION_WORKSPACE_NAVIGATION
    : IRRIGATION_WORKSPACE_NAVIGATION.filter((item) => item.id !== 'configuration'))
    .map((item) => ({
      ...item,
      label: t(`irrigation.nav.${item.id === 'configuration' ? 'settings' : item.id}` as TranslationKey),
    }));

  // The hero and the phone's overview are given the same things.
  const hero = {
    masterTitle,
    masterIsRunning,
    masterControlAvailable: masterIsKnown,
    temperature: readings.outdoorTempValue,
    humidity: readings.humidityValue,
    rainProbability: rain.rainForecastProbability,
    rainStatusLabel: rain.rainStatusLabel,
    rainSummaryTitle: rain.rainSummaryTitle,
    rainSummaryDescription: rain.rainSummaryDescription,
    rainSensorEnabled,
    rainSensorSyncing: isRainSensorSyncing,
    onRainSensorToggle: () => {
      void handleRainSensorToggle();
    },
    onPrimaryAction: () => {
      void handleMasterPrimaryAction();
    },
  };

  return (
    <AppWorkspaceShell
      appName={t('irrigation.appName')}
      appSubtitle={t('irrigation.appSubtitle')}
      appIcon={Sprout}
      // Green from the theme: the fixed mint read at 1.9:1 on the light canvas.
      accentColor="var(--ui-tone-power-icon-bg)"
      navigationItems={workspaceNavigationItems}
      activeNavigationId={activeWorkspaceSection === 'zonesManagement' ? 'zones' : activeWorkspaceSection}
      onNavigationChange={handleWorkspaceNavigation}
      onBack={() => onNavigate('/home')}
      statusLabel={haConnected ? t('irrigation.status.connected') : t('irrigation.status.local')}
      mobileHeaderOverlay={!['configuration', 'zonesManagement'].includes(activeWorkspaceSection)}
      mobileHeaderHidden
      mobileBackInNavigation
      mobileNavigationHidden={activeWorkspaceSection === 'configuration' || activeWorkspaceSection === 'zonesManagement'}
      contentClassName="bg-[color:var(--ui-bg-grouped)] md:bg-transparent"
    >
      {activeWorkspaceSection === 'configuration' ? (
        <IrrigationConfigurationPage
          config={irrigationConfigurationDraft}
          canConfigure={canConfigureApps}
          status={configurationStatus as SettingsPageStatus}
          revision={configurationRevision}
          hasUnsavedChanges={hasUnsavedConfigurationChanges}
          binarySensorOptions={binarySensorOptions}
          weatherOptions={weatherOptions}
          sensorOptions={sensorOptions}
          zoneEntityOptions={zoneEntityOptions}
          entityStates={haStates}
          onFieldChange={draft.updateConfigurationDraftField}
          onApplySuggestedConfiguration={draft.applySuggestedIrrigationConfiguration}
          onSave={() => {
            void saveSharedIrrigationConfiguration();
          }}
          onBack={() => handleWorkspaceNavigation('overview')}
        />
      ) : activeWorkspaceSection === 'zonesManagement' ? (
        <IrrigationZonesManagementPage
          config={irrigationConfigurationDraft}
          canConfigure={canConfigureApps}
          status={configurationStatus as SettingsPageStatus}
          hasUnsavedChanges={hasUnsavedConfigurationChanges}
          sensorOptions={sensorOptions}
          zoneEntityOptions={zoneEntityOptions}
          entityStates={haStates}
          onZoneChange={draft.updateZoneConfigurationField}
          onAddZone={draft.addConfigurationZone}
          onRemoveZone={draft.removeZone}
          onMoveZone={draft.moveConfigurationZone}
          onSave={() => {
            void saveSharedIrrigationConfiguration();
          }}
          onBack={() => handleWorkspaceNavigation('zones')}
        />
      ) : (
      <>
      <IrrigationWorkspaceBoard
        activeWorkspaceSection={activeWorkspaceSection}
        rootRef={irrigationProgressRootRef}
        hero={hero}
        onConfigure={canConfigureApps ? () => handleWorkspaceNavigation('configuration') : undefined}
      >
        <IrrigationSectionHeaders
          activeWorkspaceSection={activeWorkspaceSection}
          canConfigureApps={canConfigureApps}
          calendarZones={calendarZones}
          rainProtectionActive={rainSensorEnabled}
          rainDetected={Boolean(rainSensorEntityId && !rainSensorUnavailable && rainSensorActive)}
          onOpenProgram={programs.openZoneConfigModal}
          onSectionChange={handleWorkspaceNavigation}
        />
        <IrrigationOverviewCards
          activeWorkspaceSection={activeWorkspaceSection}
          readings={readings}
          zones={zones}
          overviewNextCycleLabel={overviewNextCycleLabel}
          overviewScheduleItems={overviewScheduleItems}
          onSectionChange={handleWorkspaceNavigation}
        />
        <IrrigationZonesSection
          activeWorkspaceSection={activeWorkspaceSection}
          canConfigureApps={canConfigureApps}
          zones={zones}
          configuredZonesCount={consumptionSummary.configuredZonesCount}
          onOpenProgram={programs.openZoneConfigModal}
          onDurationChange={manualRuns.updateZoneManualDuration}
          onStartManual={manualRuns.startZoneManualMode}
          onStopManual={manualRuns.stopZoneManualMode}
          onSectionChange={handleWorkspaceNavigation}
        />
        <IrrigationUsageSection
          activeWorkspaceSection={activeWorkspaceSection}
          canConfigureApps={canConfigureApps}
          consumptionPeriod={consumptionPeriod}
          onPeriodChange={setConsumptionPeriod}
          consumptionHistory={consumptionHistory}
          summary={consumptionSummary}
          onSectionChange={handleWorkspaceNavigation}
        />
      </IrrigationWorkspaceBoard>

      <ZoneConfigModal
        isOpen={programs.isConfigOpen}
        zoneConfig={programs.editingZoneConfig}
        onClose={programs.closeZoneConfigModal}
        onSave={() => {
          void programs.handleSaveZoneProgramming();
        }}
        onToggleDay={programs.handleEditingZoneToggleDay}
        onStartTimeChange={programs.handleEditingZoneStartTimeChange}
        onAddStartTime={programs.handleEditingZoneAddStartTime}
        onRemoveStartTime={programs.handleEditingZoneRemoveStartTime}
        onBaseDurationChange={programs.handleEditingZoneBaseDurationChange}
      />
      </>
      )}
    </AppWorkspaceShell>
  );
}
