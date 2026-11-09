import React, { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { useNotifications } from '../../../context/NotificationProvider';
import type { useConsumptionConfig } from '../../../hooks/useConsumptionConfig';
import { createConsumptionDashboardData } from '../../../services/consumptionReadings';
import type { ConsumptionCardId } from '../../../services/consumptionTypes';
import type { useProfileSettings } from '../../../hooks/useProfileSettings';
import type { HaRegistrySnapshot } from '../../../services/haRegistryService';
import type { DashboardSecurityValue } from '../../../security/dashboardAccess';
import type { Widget } from '../../../types/dashboardModels';
import type { HomeAttentionItem } from '../../homeAttention/homeAttentionEngine';
import {
  AppGallery,
  AutomationsBuilder,
  ConsumptionDashboardPage,
  ConsumptionEditorSidebar,
  EquipmentPage,
  MediaDashboard,
  MusicLibraryPage,
  RadioPage,
  RoomsDashboard,
  SecondaryWorkspaceLoading,
  TvPage,
} from './mainBoardWorkspaces';
import { ProfileRoute } from './ProfileRoute';
import { SecurityRoute } from './SecurityRoute';
import { SettingsRoute } from './SettingsRoute';
import { HomeRoute, WithHaStates } from './storeViews';
import { HouseModeBar } from '../../../compact/modes/HouseModeBar';
import { HomeFamilyGlance } from '../../../compact/home/showcase/HomeFamilyGlance';
import { HomePowerGlance } from '../../../compact/home/showcase/HomePowerGlance';
import { lightsPowerCommands } from '../../../compact/home/showcase/lightsModel';
import type { HaConnection } from './useHaConnection';
import type { ShellNavigation } from './useShellNavigation';
import type { DashboardLayoutState } from './useDashboardLayoutState';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { EditorSession } from './useEditorSession';
import type { EditorSessionActions } from './useEditorSessionActions';
import type { LayoutMutations } from './useLayoutMutations';
import type { DeviceCommands } from './useDeviceCommands';
import type { ProfileMembers } from './useProfileMembers';
import type { useOAuthFlow } from './useOAuthFlow';

const NOT_LOADING_STATUSES = ['error', 'offline', 'reauth_required', 'disconnected_by_user'];

export type MainBoardRoutesProps = {
  connection: HaConnection;
  navigation: ShellNavigation;
  profileSettings: ReturnType<typeof useProfileSettings>;
  profile: ProfileMembers;
  layout: DashboardLayoutState;
  persistence: DashboardPersistence;
  isEditMode: boolean;
  session: EditorSession;
  sessionActions: EditorSessionActions;
  mutations: LayoutMutations;
  commands: DeviceCommands;
  registries: HaRegistrySnapshot;
  oauth: ReturnType<typeof useOAuthFlow>;
  consumption: ReturnType<typeof useConsumptionConfig>;
  selectedConsumptionCardId: ConsumptionCardId | null;
  setSelectedConsumptionCardId: (cardId: ConsumptionCardId | null) => void;
  sensorHistoryByEntity: Record<string, number[]>;
  cameraPtzEntityIds: string[];
  isCompactViewport: boolean;
  placeLabel: string;
  attentionItems: HomeAttentionItem[];
  activityBadgeCount: number;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onOpenTile: (widget: Widget) => void;
  onOpenEntity: (entityId: string) => void;
  onConfigureWidget: (widgetId: string) => void;
  onConfigureWeather: () => void;
  onOpenWeather: () => void;
  onOpenActivity: () => void;
  onOpenBaby?: () => void;
  onNotify: ReturnType<typeof useNotifications>['addNotification'];
};

/** The page in the board's main area, chosen by the route. */
export function MainBoardRoutes(props: MainBoardRoutesProps) {
  const { t } = useI18n();
  const { connection, navigation, profileSettings, profile, layout, persistence, isEditMode, commands } = props;
  const { isProfileOpen, canUseBrowserRouteNavigation, internalNavigationRoute, currentNavigationRoute } = navigation;
  const security: DashboardSecurityValue = connection.dashboardSecurity;
  const layoutPersistence = persistence.persistence;
  const { haStatus, isHaConnected, haAreas, haCurrentUser } = connection;
  // Hidden or disabled in Home Assistant: left off Home.
  const hiddenEntityIds = useMemo(
    () =>
      new Set(
        props.registries.entities.filter((entry) => entry.hiddenBy || entry.disabledBy).map((entry) => entry.entityId),
      ),
    [props.registries.entities],
  );

  return (
    <React.Suspense fallback={<SecondaryWorkspaceLoading />}>
      {isProfileOpen ? (
        <ProfileRoute
          profile={profile}
          currentUser={haCurrentUser}
          isHaConnected={isHaConnected}
          haStatus={haStatus}
          callHaApi={connection.callHaApi}
          initialSection={navigation.profileInitialSection}
          onClose={navigation.closeProfileRoute}
          appearanceMode={profileSettings.appearanceMode}
          background={profileSettings.background}
          onBackgroundChange={profileSettings.setBackground}
          navigationRoute={currentNavigationRoute}
          onNavigate={navigation.navigateWithinDashboard}
        />
      ) : navigation.isConsumptionView ? (
        <WithHaStates raw>
          {(haStates) => {
            const haEntityIds = Object.keys(haStates);
            return (
              <>
                <div className="h-full min-h-0 flex-1 overflow-hidden">
                  <ConsumptionDashboardPage
                    embedded
                    suppressBrowserNavigation={!canUseBrowserRouteNavigation}
                    navigationRoute={internalNavigationRoute}
                    isEditMode={isEditMode}
                    compactEditMode={isEditMode && props.isCompactViewport}
                    selectedCardId={props.selectedConsumptionCardId}
                    data={createConsumptionDashboardData(props.consumption.config, haStates)}
                    // Until Home Assistant's states arrive nothing can be read, and
                    // the page must not claim that nothing is configured.
                    isLoading={haEntityIds.length === 0 && !NOT_LOADING_STATUSES.includes(haStatus)}
                    onDetailViewChange={navigation.setIsConsumptionDetailView}
                    energy={{
                      connected: isHaConnected,
                      callApi: connection.callHaApi,
                      cards: props.consumption.config.appliances,
                      // The tariff is the household's: Home Assistant administrators set it.
                      canConfigureTariff: Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner),
                      userId: haCurrentUser?.id ?? '',
                    }}
                    onOpenConfiguration={
                      props.session.canToggleEditMode && !isEditMode ? props.sessionActions.requestToggleEditMode : undefined
                    }
                    onSelectCard={(cardId) => {
                      if (!isEditMode) {
                        return;
                      }
                      props.setSelectedConsumptionCardId(cardId);
                    }}
                  />
                </div>
                {isEditMode && !props.isCompactViewport && !navigation.isConsumptionDetailView ? (
                  <ConsumptionEditorSidebar
                    selectedCardId={props.selectedConsumptionCardId}
                    onSelectCard={props.setSelectedConsumptionCardId}
                    config={props.consumption.config}
                    haEntityIds={haEntityIds}
                    haConnected={isHaConnected}
                    onUpdateConfigField={props.consumption.updateConfigField}
                    onUpdateApplianceField={props.consumption.updateApplianceField}
                    onAddAppliance={props.consumption.addAppliance}
                    onRemoveAppliance={props.consumption.removeAppliance}
                    onResetConfig={props.consumption.resetConfig}
                  />
                ) : null}
              </>
            );
          }}
        </WithHaStates>
      ) : navigation.isAutomationView ? (
        <div className="h-full min-h-0 flex-1 overflow-hidden">
          <WithHaStates raw>
            {(haStates) => (
              <AutomationsBuilder
                haStates={haStates}
                haStatus={haStatus}
                canManageAutomations={security.can('manage_automations')}
                automationConfigChannelAvailable={connection.capabilities.automationConfig}
                onCallService={connection.callHaService}
                onCallRest={connection.callHaRest}
                onCallApi={connection.callHaApi}
                currentUserId={haCurrentUser?.id ?? ''}
              />
            )}
          </WithHaStates>
        </div>
      ) : navigation.isAppGalleryView ? (
        <div className="h-full min-h-0 flex-1 overflow-hidden">
          <WithHaStates>
            {(haStates) => (
              <AppGallery
                canConfigureApps={security.can('edit_dashboard')}
                currentUserId={haCurrentUser?.id ?? null}
                suppressBrowserNavigation={!canUseBrowserRouteNavigation}
                navigationRoute={internalNavigationRoute}
                haConnected={isHaConnected}
                haStates={haStates}
                haEntityIds={Object.keys(haStates)}
                haUrl={connection.haUrl}
                haToken={profileSettings.haToken}
                onCallService={connection.callHaService}
                onCallApi={connection.callHaApi}
                onCallRest={connection.callHaRest}
                onNavigate={navigation.navigateWithinDashboard}
                onNotify={props.onNotify}
              />
            )}
          </WithHaStates>
        </div>
      ) : navigation.isMediaView ? (
        <div className="h-full min-h-0 flex-1 overflow-hidden">
          {navigation.isTvView ? (
            <TvPage
              connected={isHaConnected}
              callApi={connection.callHaApi}
              // Saving the household's TV favourites goes through
              // casaui/config/set, which callHaApi allows only with manage_rooms.
              canConfigure={Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner) && security.can('manage_rooms')}
              userId={haCurrentUser?.id ?? ''}
            />
          ) : navigation.isRadioView ? (
            <RadioPage onNavigate={navigation.navigateWithinDashboard} />
          ) : navigation.isMusicLibraryView || navigation.isPodcastsView ? (
            <MusicLibraryPage
              // Each tab starts on its own list, search and all.
              key={navigation.isPodcastsView ? 'podcasts' : 'library'}
              view={navigation.isPodcastsView ? 'podcasts' : 'library'}
              connected={isHaConnected}
              callApi={connection.callHaApi}
              onNavigate={navigation.navigateWithinDashboard}
            />
          ) : (
            <WithHaStates>
              {(haStates) => (
                <MediaDashboard
                  haConnected={isHaConnected}
                  haStates={haStates}
                  haAreas={haAreas}
                  haEntityRegistry={props.registries.entities}
                  haDeviceRegistry={props.registries.devices}
                  runHaCoordinatedCommand={commands.runHaCoordinatedCommand}
                  onOpenPlayer={props.onOpenEntity}
                  onNavigate={navigation.navigateWithinDashboard}
                />
              )}
            </WithHaStates>
          )}
        </div>
      ) : navigation.isEquipmentView ? (
        <div className="h-full min-h-0 flex-1 overflow-hidden">
          <EquipmentPage
            route={currentNavigationRoute}
            onNavigate={navigation.navigateWithinDashboard}
            connected={isHaConnected}
            callApi={connection.callHaApi}
            callService={connection.callHaService}
            areas={haAreas}
            entityRegistry={props.registries.entities}
            deviceRegistry={props.registries.devices}
            isAdmin={Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner)}
            // The hidden appliances are the household's: casaui/config/set,
            // which callHaApi allows only with manage_rooms.
            canConfigure={Boolean(haCurrentUser?.isAdmin || haCurrentUser?.isOwner) && security.can('manage_rooms')}
            userId={haCurrentUser?.id ?? ''}
            userName={haCurrentUser?.name || profile.userName}
          />
        </div>
      ) : navigation.isSecurityView ? (
        <SecurityRoute
          connection={connection}
          navigation={navigation}
          persistence={persistence}
          widgets={layout.widgets}
          isEditMode={isEditMode}
          profile={profile}
          commands={commands}
          registries={props.registries}
          cameraPtzEntityIds={props.cameraPtzEntityIds}
        />
      ) : navigation.isSettingsView ? (
        <SettingsRoute
          connection={connection}
          navigation={navigation}
          profileSettings={profileSettings}
          profile={profile}
          layout={layout}
          persistence={persistence}
          registries={props.registries}
          oauth={props.oauth}
          sensorHistoryByEntity={props.sensorHistoryByEntity}
        />
      ) : navigation.isRoomsView ? (
        // Rooms and Home share the device detail: a tile opens it on either
        // page, and Rooms switches through Home's commands.
        <div className="h-full min-h-0 flex-1 overflow-hidden">
          <WithHaStates>
            {(haStates) => (
              <RoomsDashboard
                onOpenEntity={props.onOpenEntity}
                onToggleTile={commands.toggleWidgetFromTile}
                onClimateStep={(widget, nextSetpoint) => commands.climate.setClimateTargetTemp(nextSetpoint, widget)}
                onLockTile={(widget) => void commands.security.callLockAction('lock', undefined, widget)}
                sharedHiddenEntitiesByRoom={layoutPersistence.sharedPresentation?.rooms.hiddenEntitiesByRoom ?? null}
                onPublishHiddenEntitiesByRoom={layoutPersistence.publishRoomsHiddenEntities}
                isEditMode={isEditMode}
                suppressBrowserNavigation={!canUseBrowserRouteNavigation}
                navigationRoute={internalNavigationRoute}
                isLoading={haStatus === 'connecting'}
                haConnected={isHaConnected}
                canManageRooms={security.can('manage_rooms')}
                haAreas={haAreas}
                haStates={haStates}
                onCallService={connection.callHaService}
                onCallApi={connection.callHaApi}
                cameraPtzEntityIds={props.cameraPtzEntityIds}
                onCameraPtzMove={(entityId, direction) => commands.camera.moveCameraPtz(direction, entityId)}
                onCameraPtzStop={(entityId) => commands.camera.stopCameraPtz(entityId)}
                requestedRoomId={navigation.requestedRoomId}
                registries={props.registries.registries}
                onRefreshRegistries={() => connection.registries.refresh(['entity', 'device'])}
              />
            )}
          </WithHaStates>
        </div>
      ) : (
        <div className="h-full min-h-0 min-w-0 flex-1">
          <HomeRoute
            sections={layout.sections}
            widgets={layout.widgets}
            areas={haAreas}
            hiddenEntityIds={hiddenEntityIds}
            connection={isHaConnected ? 'connected' : haStatus === 'connecting' || haStatus === 'reconnecting' ? 'loading' : 'offline'}
            isPhone={props.isCompactViewport}
            placeLabel={props.placeLabel || undefined}
            attentionItems={props.attentionItems}
            activityBadge={props.activityBadgeCount}
            user={{
              name: profile.userName,
              avatarUrl: profile.currentUserAvatarUrl,
              onOpen: () => navigation.openProfileRoute('members'),
            }}
            editing={{
              canEdit: props.session.canToggleEditMode,
              isEditing: isEditMode,
              isBusy: props.session.isDashboardSaveBusy,
              hasUnsavedChanges: props.session.hasUnsavedDashboardEdits,
              statusLabel:
                props.sessionActions.dashboardLayoutSaveStatus.phase === 'error'
                  ? t('compact.edit.saveFailed')
                  : props.sessionActions.dashboardLayoutSaveStatus.phase === 'dirty'
                    ? t('compact.edit.unsaved')
                    : undefined,
              onEnter: () => void props.sessionActions.confirmEditAction('enter'),
              onDone: () => void props.sessionActions.confirmEditAction('exit'),
              onDiscard: props.session.discardDashboardEditSession,
              onRegenerate: props.canRegenerate ? props.onRegenerate : undefined,
              onUpdateWidget: props.mutations.updateWidget,
              onRemoveWidget: props.mutations.removeWidgetById,
              onConfigureWeather: props.onConfigureWeather,
              onConfigureWidget: props.onConfigureWidget,
            }}
            onToggleTile={commands.toggleWidgetFromTile}
            onOpenTile={props.onOpenTile}
            onClimateStep={(widget, nextSetpoint) => commands.climate.setClimateTargetTemp(nextSetpoint, widget)}
            onOpenRoom={(areaId) => {
              navigation.setRequestedRoomId(areaId);
              navigation.navigateWithinDashboard('/rooms');
            }}
            onOpenActivity={props.onOpenActivity}
            onOpenBaby={props.onOpenBaby}
            onOpenWeather={props.onOpenWeather}
            modes={<HouseModeBar callApi={connection.callHaApi} connected={isHaConnected} />}
            callApi={connection.callHaApi}
            lightRegistry={props.registries}
            onOpenEntity={props.onOpenEntity}
            // "All off", its undo and the lights without a card: one
            // coordinated command per light, so each shows pending, slow and
            // failed like a tile.
            onSetLightsPower={(targets, on) =>
              lightsPowerCommands(
                targets.map((widget) => widget.entityId),
                on,
                t('surface.quickControl.stateUnconfirmed'),
              ).forEach((command) => void commands.runHaCoordinatedCommand(command))
            }
            power={
              <HomePowerGlance
                connected={isHaConnected}
                callApi={connection.callHaApi}
                cards={props.consumption.config.appliances}
                onOpen={() => navigation.navigateWithinDashboard('/consumi')}
              />
            }
            family={<HomeFamilyGlance />}
          />
        </div>
      )}
    </React.Suspense>
  );
}
