/**
 * The Security page: the alarm's shield, the cameras, the sensors and the
 * day's events, with the pages of all cameras and all sensors behind them.
 *
 * This file only puts the page together. What it shows is worked out in
 * ./security/page/useSecurityPage.ts, and each part is drawn by a component
 * under ./security.
 */
import CameraViewer from '../components/camera/CameraViewer';
import { useI18n } from '../i18n/I18nProvider';
import { SecurityAlarmAuthDialog } from './security/alarm/SecurityAlarmAuthDialog';
import { SecurityMainShield } from './security/alarm/SecurityMainShield';
import { SecurityNoAlarmPanel } from './security/alarm/SecurityNoAlarmPanel';
import { SecuritySosButton } from './security/alarm/SecuritySosButton';
import { SecuritySosConfirmModal } from './security/alarm/SecuritySosConfirmModal';
import { SecurityCameraSection } from './security/cameras/SecurityCameraSection';
import { MAX_CAMERAS_ON_DASHBOARD } from './security/cameras/securityCameraModel';
import { SecurityEventsSection } from './security/events/SecurityEventsSection';
import { SecurityPageHeader } from './security/page/SecurityPageHeader';
import { UI_FLAGS } from './security/page/securityPageFlags';
import { useSecurityPage } from './security/page/useSecurityPage';
import type { SecurityDashboardProps } from './security/securityTypes';
import { SecuritySensorDirectoryPage } from './security/sensors/SecuritySensorDirectoryPage';
import { SecuritySensorList } from './security/sensors/SecuritySensorList';
import { SecurityEntityPickerSheet } from './security/settings/SecurityEntityPickerSheet';
import { SecuritySettingsPanel } from './security/settings/SecuritySettingsPanel';

export function SecurityDashboard(props: SecurityDashboardProps) {
  const {
    isEditMode = false,
    canManageSecurity = false,
    haConnected = false,
    onCallApi = undefined,
    onCameraPtzMove,
    onCameraPtzStop,
  } = props;
  const { t } = useI18n();
  const page = useSecurityPage(props);
  const { setting, editMode, alarmChoice, sensors, cameras, panel, biometric, navigation, auth, commandState } = page;
  const { settingsSaveError } = setting;
  const { effectiveSecurityEditMode, isMobileSecurityEditMode, setIsMobileSecurityEditMode } = editMode;
  const { isSensorSelectorOpen, setIsSensorSelectorOpen, isCameraSelectorOpen, setIsCameraSelectorOpen } = editMode;
  const { filteredSensors, sensorSearchQuery, setSensorSearchQuery, selectedSensorEntityIds } = sensors;
  const { activeCamera, activeCameraEntityId, setActiveCameraEntityId, selectedCameraEntityIds } = cameras;
  const { isCameraDirectoryView, isSensorDirectoryView, isSecurityDirectoryView, openSecurityOverviewPage } = navigation;
  const { alarmCommandsAvailable, isAlarmTransitioning, commandFeedback } = commandState;
  const { beginAlarmStateChange, requestAlarmStateChange } = page.commands;
  const { primaryShieldActionTarget, primaryShieldActionLabel } = page.primaryAction;
  const { hasActiveArmingDelay, delayProgress, delayRemainingSeconds } = page.armingDelay;
  const { resolvedShieldState, currentVisual, alarmStatusLabel } = page.shield;
  const actions = page.settingActions;

  return (
    <div className={isSecurityDirectoryView ? 'h-full w-full overflow-y-auto p-0' : 'dashboard-page-scroll'}>
      {!isSecurityDirectoryView ? (
        <SecurityPageHeader
          canManageSecurity={canManageSecurity}
          isEditMode={isEditMode}
          isMobileSecurityEditMode={isMobileSecurityEditMode}
          onToggleMobileEditMode={() => setIsMobileSecurityEditMode((current) => !current)}
          settingsSaveError={settingsSaveError}
        />
      ) : null}

      {isCameraDirectoryView ? (
        <div className="h-full">
          <SecurityCameraSection
            cameras={cameras.cameras}
            isDedicatedPage
            isEditMode={effectiveSecurityEditMode}
            selectedCount={selectedCameraEntityIds.length}
            totalCount={cameras.availableCameraEntities.length}
            onOpenSelector={() => setIsCameraSelectorOpen(true)}
            onBackToOverview={openSecurityOverviewPage}
            onOpenCamera={setActiveCameraEntityId}
          />
        </div>
      ) : isSensorDirectoryView ? (
        <div className="h-full">
          <SecuritySensorDirectoryPage
            sensors={filteredSensors}
            query={sensorSearchQuery}
            onQueryChange={setSensorSearchQuery}
            onBackToOverview={openSecurityOverviewPage}
          />
        </div>
      ) : (
        <div className="dashboard-page-content-wide mt-4 space-y-4 sm:mt-6 sm:space-y-6">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4 sm:gap-6">
            {!effectiveSecurityEditMode && haConnected && alarmChoice.availableAlarmEntities.length === 0 ? (
              <SecurityNoAlarmPanel />
            ) : !effectiveSecurityEditMode ? (
              <SecurityMainShield
                visual={currentVisual}
                statusLabel={alarmStatusLabel}
                isTransitioning={isAlarmTransitioning}
                showDelayProgress={hasActiveArmingDelay}
                delayProgress={delayProgress}
                delayRemainingSeconds={delayRemainingSeconds}
                onPrimaryAction={() => primaryShieldActionTarget && requestAlarmStateChange(primaryShieldActionTarget)}
                primaryActionLabel={primaryShieldActionLabel}
                activeState={resolvedShieldState}
                onActionChange={requestAlarmStateChange}
                alarmOptions={panel.alarmOptions}
                disabled={!alarmCommandsAvailable || isAlarmTransitioning || !primaryShieldActionTarget}
                commandFeedback={commandFeedback.text}
              />
            ) : (
              <SecuritySettingsPanel
                alarmDropdownOptions={alarmChoice.alarmDropdownOptions}
                selectedAlarmEntityId={alarmChoice.selectedAlarmEntityId}
                selectAlarmEntity={actions.selectAlarmEntity}
                activeAlarmSecurityProfile={panel.activeAlarmSecurityProfile}
                alarmHasCodeCapability={panel.alarmHasCodeCapability}
                isAlarmCodeTextual={panel.isAlarmCodeTextual}
                biometricStatus={biometric.biometricStatus}
                enrollBiometric={biometric.enrollBiometric}
                isBiometricBusy={biometric.isBiometricBusy}
                biometricAvailable={biometric.biometricAvailable}
                isDeviceEnrolled={page.deviceAuth.isEnrolled}
                biometricMessage={biometric.biometricMessage}
              />
            )}

            <SecurityCameraSection
              cameras={cameras.cameras}
              previewLimit={MAX_CAMERAS_ON_DASHBOARD}
              isEditMode={effectiveSecurityEditMode}
              selectedCount={selectedCameraEntityIds.length}
              totalCount={cameras.availableCameraEntities.length}
              onOpenSelector={() => setIsCameraSelectorOpen(true)}
              onOpenAll={navigation.openAllCamerasPage}
              onOpenCamera={setActiveCameraEntityId}
            />
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4 sm:gap-6">
            <SecuritySensorList
              sensors={filteredSensors}
              query={sensorSearchQuery}
              onQueryChange={setSensorSearchQuery}
              isEditMode={effectiveSecurityEditMode}
              selectedCount={selectedSensorEntityIds.length}
              totalCount={sensors.availableSecuritySensorEntities.length}
              onOpenSelector={() => setIsSensorSelectorOpen(true)}
              onOpenAll={navigation.openAllSensorsPage}
            />

            {UI_FLAGS.showEventFeed ? (
              <SecurityEventsSection
                status={page.events.status}
                rows={page.events.rows}
                haConnected={haConnected}
                canLoad={typeof onCallApi === 'function'}
                headerAction={panel.triggerSupported ? (
                  <SecuritySosButton
                    onClick={() => requestAlarmStateChange('triggered')}
                    disabled={!alarmCommandsAvailable || isAlarmTransitioning}
                  />
                ) : null}
              />
            ) : null}
          </div>
        </div>
      )}

      <SecurityEntityPickerSheet
        isOpen={effectiveSecurityEditMode && isSensorSelectorOpen}
        title={t('security.picker.sensorsTitle')}
        description={t('security.picker.sensorsDescription')}
        entities={sensors.sensorSelectionOptions}
        selectedEntityIds={selectedSensorEntityIds}
        errorMessage={settingsSaveError}
        onToggleEntity={actions.toggleVisibleSensorEntity}
        onSelectAll={actions.selectAllSensors}
        onSelectNone={actions.selectNoSensors}
        onClose={() => setIsSensorSelectorOpen(false)}
      />

      <SecurityEntityPickerSheet
        isOpen={effectiveSecurityEditMode && isCameraSelectorOpen}
        title={t('security.picker.camerasTitle')}
        description={t('security.picker.camerasDescription')}
        entities={cameras.cameraSelectionOptions}
        selectedEntityIds={selectedCameraEntityIds}
        errorMessage={settingsSaveError}
        onToggleEntity={actions.toggleVisibleCameraEntity}
        onSelectAll={actions.selectAllCameras}
        onSelectNone={actions.selectNoCameras}
        onClose={() => setIsCameraSelectorOpen(false)}
      />

      <CameraViewer
        isOpen={Boolean(activeCamera)}
        cameras={cameras.cameras.map((camera) => camera.viewerItem)}
        activeEntityId={activeCameraEntityId}
        onActiveEntityChange={setActiveCameraEntityId}
        onClose={() => setActiveCameraEntityId(null)}
        commandsEnabled={!effectiveSecurityEditMode && haConnected}
        onPtzMove={onCameraPtzMove}
        onPtzStop={onCameraPtzStop}
      />

      <SecurityAlarmAuthDialog
        panel={panel}
        auth={auth}
        confirmPendingDeviceAuth={page.verification.confirmPendingDeviceAuth}
        verifyWithPin={page.verification.verifyWithPin}
      />

      <SecuritySosConfirmModal
        dangerActionState={commandState.dangerActionState}
        setDangerActionState={commandState.setDangerActionState}
        beginAlarmStateChange={beginAlarmStateChange}
        isAuthBusy={auth.isAuthBusy}
      />
    </div>
  );
}

export default SecurityDashboard;
