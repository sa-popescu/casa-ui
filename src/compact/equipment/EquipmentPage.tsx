import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ChevronLeft, Send } from 'lucide-react';
import { Tabs } from '../../components/compact';
import { useHaStates } from '../../hooks/useHaEntities';
import type { HaArea } from '../../services/haAreas';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { DEVICE_COMMAND_TYPE, DEVICE_FORGET_TYPE, type DeviceInfo } from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import { DeviceSettingsPage } from '../devices/DeviceSettingsPage';
import { AppNotificationsSettings } from '../devices/AppNotificationsSettings';
import { ThisDeviceSettings } from '../devices/DevicesSettings';
import { useCasaDevices } from '../devices/useCasaDevices';
import { publishToast } from '../shell/toastBus';
import { WallTabletSettingsPage } from '../tablet/WallTabletSettingsPage';
import { TV_ROUTE } from '../tv/tvRoute';
import { AppliancePage } from './appliances/AppliancePage';
import { AppliancesTab } from './appliances/AppliancesTab';
import { useRunService, type ServiceCaller } from './appliances/applianceControls';
import { discoverAppliances } from './appliances/applianceModel';
import { replacedDatesOf } from './consumables/consumableModel';
import { withKnown } from './appliances/newAppliances';
import { useApplianceSettings } from './appliances/useApplianceSettings';
import { compileProfiles, effectiveProfiles, effectiveRules } from './profiles/applianceSettings';
import type { DeviceEdits } from './profiles/deviceEdits';
import {
  APPLIANCES_ROUTE,
  EQUIPMENT_ROUTE,
  PROFILES_ROUTE,
  THIS_DEVICE_ROUTE,
  applianceRoute,
  newProfileRoute,
  parseEquipmentRoute,
  profileRoute,
  sceneTestRoute,
  screenRoute,
} from './equipmentRoute';
import { SceneTestPage } from '../weatherScene/SceneTestPage';
import { ProfileEditorPage } from './profileEditor/ProfileEditorPage';
import { ProfilesListPage } from './profileEditor/ProfilesListPage';
import { MessageDialog, type MessageOptions } from './screens/MessageDialog';
import { ScreensTab, type ScreenFacts } from './screens/ScreensTab';
import { connectivityEntityOf, screenAreaId } from './screens/screenModel';
import './equipment.css';
import './profileEditor/profileEditor.css';

export type EquipmentPageProps = {
  route: string;
  onNavigate: (route: string) => void;
  connected: boolean;
  callApi: DashboardHaApiCaller;
  callService: ServiceCaller;
  areas: readonly HaArea[];
  entityRegistry: readonly HaEntityRegistryEntry[];
  deviceRegistry: readonly HaDeviceRegistryEntry[];
  // A Home Assistant administrator: forgets screens, watches their cameras.
  isAdmin: boolean;
  // May write the household's shared configuration (the hidden appliances).
  canConfigure: boolean;
  userId: string;
  // Who the messages are from, as the screens show it.
  userName: string;
};

type Tab = 'screens' | 'appliances';

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * Dispozitive: the screens running Casa UI (tablets, phones, laptops) and the
 * appliances of the house, two tabs of one page, plus a message to one
 * screen or to all of them from anywhere on it.
 */
// The parent page or the integration does not know this shape (yet).
const isRefusedShape = (error: unknown) =>
  /unknown command|not allowed|invalid_format|extra keys/i.test(error instanceof Error ? error.message : String(error));

export default function EquipmentPage(props: EquipmentPageProps) {
  const { t } = useI18n();
  const { route, onNavigate, connected, callApi, callService, areas, entityRegistry, deviceRegistry, isAdmin } = props;
  const view = parseEquipmentRoute(route) ?? { kind: 'screens' as const };
  const casa = useCasaDevices({ connected, callApi });
  const states = useHaStates();
  const now = useNow();
  const run = useRunService(callService);
  const settings = useApplianceSettings({ connected, callApi, canConfigure: props.canConfigure, userId: props.userId });
  const [message, setMessage] = useState<{ to: string | null } | null>(null);
  const titleId = useId();

  // The profiles are compiled when the household's choices change, not on every state change.
  const { profiles: storedProfiles, rules: storedRules, devices: storedDevices } = settings.settings;
  const profiles = useMemo(() => compileProfiles(effectiveProfiles(storedProfiles)), [storedProfiles]);
  const rules = useMemo(() => effectiveRules(storedRules), [storedRules]);
  const allAppliances = useMemo(
    () => discoverAppliances({ entities: entityRegistry, devices: deviceRegistry, states, profiles, rules, deviceEdits: storedDevices }),
    [deviceRegistry, entityRegistry, profiles, rules, states, storedDevices],
  );
  /** Changes what the household keeps about one device; an empty result forgets the device. */
  const editDevice = (deviceId: string, change: (edits: DeviceEdits) => DeviceEdits) =>
    settings.save((current) => {
      const { [deviceId]: before, ...rest } = current.devices;
      const next = change(before ?? {});
      return { ...current, devices: Object.keys(next).length > 0 ? { ...rest, [deviceId]: next } : rest };
    });
  const house = useMemo(() => ({ entities: entityRegistry, devices: deviceRegistry, states }), [deviceRegistry, entityRegistry, states]);
  // When the consumables were last replaced, as the integration's sensor says now.
  const consumableDates = useMemo(() => replacedDatesOf(entityRegistry, states), [entityRegistry, states]);
  // An appliance an administrator opens is no longer news (appliances/newAppliances.ts).
  const openedId = view.kind === 'appliance' ? view.applianceId : null;
  const openedIsNew = Boolean(
    openedId && props.canConfigure && settings.loaded && settings.settings.known && !settings.settings.known.includes(openedId) && allAppliances.some((appliance) => appliance.id === openedId),
  );
  const saveSettings = settings.save;
  useEffect(() => {
    if (openedId && openedIsNew) void saveSettings((current) => withKnown(current, [openedId]));
  }, [openedId, openedIsNew, saveSettings]);
  const hiddenIds = useMemo(() => new Set(settings.hidden), [settings.hidden]);
  const appliances = allAppliances.filter((appliance) => !hiddenIds.has(appliance.id));
  const hiddenAppliances = allAppliances.filter((appliance) => hiddenIds.has(appliance.id));
  const areaName = useCallback((areaId: string | null) => (areaId ? areas.find((area) => area.area_id === areaId)?.name ?? null : null), [areas]);

  const screens = casa.devices ?? [];
  const onlineCount = screens.filter((screen) => screen.online).length;
  const factsOf = useCallback(
    (device: DeviceInfo): ScreenFacts => {
      const connectivity = connectivityEntityOf(device, entityRegistry);
      const state = connectivity ? states[connectivity] : undefined;
      const changed = state?.state === 'on' ? Date.parse(String(state.rawAttributes?.__last_changed ?? '')) : Number.NaN;
      return {
        areaName: areaName(screenAreaId(device, entityRegistry, deviceRegistry)),
        connectedSince: Number.isFinite(changed) ? changed : null,
      };
    },
    [areaName, deviceRegistry, entityRegistry, states],
  );

  const command = (deviceId: string, fields: Record<string, unknown>) => void casa.send({ type: DEVICE_COMMAND_TYPE, device_id: deviceId, ...fields });

  const sendMessage = async (targets: DeviceInfo[], text: string, options: MessageOptions) => {
    setMessage(null);
    const results = await Promise.all(
      targets.map(async (target) => {
        try {
          // Out of the black screen or the screensaver first, so it is seen.
          if (options.wake && (target.screen === 'black' || target.screen === 'screensaver')) {
            await casa.ask({ type: DEVICE_COMMAND_TYPE, device_id: target.deviceId, command: 'wake' });
          }
          const message = {
            type: DEVICE_COMMAND_TYPE,
            device_id: target.deviceId,
            command: 'message',
            text,
            ...(options.keep ? { keep: true } : {}),
          };
          try {
            await casa.ask(options.chime ? { ...message, chime: true } : message);
          } catch (error) {
            // A Home Assistant page from before 1.8.0 around this one refuses
            // the chime: the message goes without it.
            if (!options.chime || !isRefusedShape(error)) throw error;
            await casa.ask(message);
          }
          return { target, ok: true };
        } catch (error) {
          console.warn('[CasaUI:equipment] message not sent', { device: target.deviceId, error });
          return { target, ok: false };
        }
      }),
    );
    const sent = results.filter((result) => result.ok).map((result) => result.target.name);
    const failed = results.filter((result) => !result.ok).map((result) => result.target.name);
    publishToast(
      failed.length === 0
        ? { tone: 'success', title: t('equipment.message.sent', { names: sent.join(', ') }), dedupeKey: `equipment-message-${Date.now()}` }
        : {
            tone: 'failure',
            title: t('equipment.message.notSent', { names: failed.join(', ') }),
            message: sent.length > 0 ? t('equipment.message.sent', { names: sent.join(', ') }) : undefined,
            dedupeKey: `equipment-message-failed-${Date.now()}`,
          },
    );
    casa.refreshSoon();
  };

  const forget = async (deviceIds: string[]) => {
    for (const deviceId of deviceIds) {
      if (deviceId === casa.agent?.deviceId) casa.agent.disable();
      await casa.send({ type: DEVICE_FORGET_TYPE, device_id: deviceId });
    }
    void casa.refresh();
  };

  const messageDialog = message ? (
    <MessageDialog
      screens={screens}
      initialTo={message.to}
      senderName={props.userName}
      onSend={(targets, text, options) => void sendMessage(targets, text, options)}
      onClose={() => setMessage(null)}
    />
  ) : null;

  const back = (to: string, label: string) => (
    <button type="button" className="cx-eq-back" onClick={() => onNavigate(to)}>
      <ChevronLeft size={18} aria-hidden="true" />
      {label}
    </button>
  );

  // The kinds of appliance: for those who may change the household's configuration.
  if ((view.kind === 'profiles' || view.kind === 'profile') && !props.canConfigure) {
    return (
      <div className="cx-page cx-equipment cx-eq-detail">
        {back(APPLIANCES_ROUTE, t('equipment.tab.appliances'))}
        <p className="cx-eq-muted">{t('equipment.types.adminOnly')}</p>
      </div>
    );
  }
  if (view.kind === 'profiles') {
    return (
      <ProfilesListPage
        house={house}
        store={settings}
        onBack={() => onNavigate(APPLIANCES_ROUTE)}
        onOpen={(profileId) => onNavigate(profileRoute(profileId))}
        onCopy={(profileId) => onNavigate(newProfileRoute(profileId))}
      />
    );
  }
  if (view.kind === 'profile') {
    return (
      <ProfileEditorPage
        key={`${view.profileId}:${view.copyOf ?? ''}`}
        profileId={view.profileId}
        copyOf={view.copyOf}
        house={house}
        store={settings}
        onBack={() => onNavigate(PROFILES_ROUTE)}
        onOpen={(profileId) => onNavigate(profileRoute(profileId))}
      />
    );
  }

  if (view.kind === 'appliance') {
    const appliance = allAppliances.find((entry) => entry.id === view.applianceId);
    if (!appliance) {
      return (
        <div className="cx-page cx-equipment cx-eq-detail" data-testid="appliance-page">
          {back(APPLIANCES_ROUTE, t('equipment.tab.appliances'))}
          <p className="cx-eq-muted">{t('equipment.appliance.notFound')}</p>
        </div>
      );
    }
    return (
      <AppliancePage
        appliance={appliance}
        areaName={areaName(appliance.areaId)}
        states={states}
        run={run}
        callApi={callApi}
        isAdmin={props.canConfigure}
        isHaAdmin={isAdmin}
        hidden={hiddenIds.has(appliance.id)}
        profileChoices={profiles.map((profile) => ({ id: profile.id, name: profile.name }))}
        pinnedProfile={storedDevices[appliance.id]?.profile ?? null}
        onSetProfile={(profileId) =>
          void editDevice(appliance.id, ({ profile: _profile, ...page }) => (profileId ? { ...page, profile: profileId } : page))
        }
        onSavePage={(page) => editDevice(appliance.id, ({ profile }) => ({ ...(profile ? { profile } : {}), ...page })).then((result) => result === 'saved')}
        deviceEdits={storedDevices[appliance.id]}
        consumableDates={consumableDates}
        onBack={() => onNavigate(APPLIANCES_ROUTE)}
        onSetHidden={(hidden) => {
          void settings.setHidden(appliance.id, hidden).then((ok) => {
            if (ok && hidden) onNavigate(APPLIANCES_ROUTE);
          });
        }}
        onOpenChannels={appliance.profile.blocks.some((block) => block.type === 'tv') ? () => onNavigate(TV_ROUTE) : undefined}
      />
    );
  }

  if (view.kind === 'screen') {
    const device = screens.find((screen) => screen.deviceId === view.deviceId);
    const facts = device ? factsOf(device) : { areaName: null, connectedSince: null };
    return (
      <div className="cx-page cx-equipment cx-eq-detail" data-testid="screen-page">
        {back(EQUIPMENT_ROUTE, t('equipment.tab.screens'))}
        <DeviceSettingsPage
          deviceId={view.deviceId}
          connected={connected}
          callApi={callApi}
          isAdmin={isAdmin}
          areaName={facts.areaName}
          connectedSince={facts.connectedSince}
          connectivityEntityId={device ? connectivityEntityOf(device, entityRegistry) : null}
          onMessage={() => setMessage({ to: view.deviceId })}
          onOpenThisDevice={() => onNavigate(THIS_DEVICE_ROUTE)}
          onForgotten={() => onNavigate(EQUIPMENT_ROUTE)}
        />
        {messageDialog}
      </div>
    );
  }

  if (view.kind === 'sceneTest') {
    // Back to Home when it ends, as a wall tablet would be.
    return <SceneTestPage weather={view.weather} onDone={() => onNavigate('/home')} />;
  }

  if (view.kind === 'thisDevice') {
    return (
      <div className="cx-page cx-equipment cx-eq-detail" data-testid="this-device-page">
        {back(EQUIPMENT_ROUTE, t('equipment.tab.screens'))}
        <h1 className="cx-eq-detail__title">{t('devices.this.title')}</h1>
        <div className="cx-eq-columns">
          <div>
            <AppNotificationsSettings connected={connected} callApi={callApi} />
            <ThisDeviceSettings connected={connected} callApi={callApi} />
          </div>
          <div>
            <WallTabletSettingsPage states={states} />
            {isAdmin ? (
              <section className="cx-eq-panel" aria-labelledby="scene-test-title">
                <h2 id="scene-test-title" className="cx-eq-panel__title">{t('devices.sceneTest.title')}</h2>
                <p className="cx-pe-hint">{t('devices.sceneTest.hint')}</p>
                <div className="cx-eq-buttons">
                  {(['rain', 'storm', 'snow'] as const).map((weather) => (
                    <button key={weather} type="button" className="ui-button" onClick={() => onNavigate(sceneTestRoute(weather))}>
                      {t(`devices.sceneTest.weather.${weather}` as TranslationKey)}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const tab: Tab = view.kind === 'appliances' ? 'appliances' : 'screens';
  return (
    <div className="cx-page cx-equipment" data-testid="equipment-page">
      <header className="cx-page__header cx-equipment__header">
        <div className="cx-page__titles">
          <h1 id={titleId} className="cx-page__title">{t('navigation.equipment')}</h1>
        </div>
        <button
          type="button"
          className="cx-equipment__send"
          onClick={() => setMessage({ to: null })}
          disabled={!casa.usable}
          aria-label={t('equipment.message.open')}
          data-testid="equipment-send-message"
        >
          <Send size={17} aria-hidden="true" />
          <span className="cx-equipment__send-label">{t('equipment.message.open')}</span>
        </button>
      </header>
      <div className="cx-equipment__tabs">
        <Tabs
          label={t('equipment.tabs')}
          tabs={[
            { value: 'screens', label: casa.devices ? t('equipment.tab.screensCount', { online: onlineCount, total: screens.length }) : t('equipment.tab.screens') },
            { value: 'appliances', label: t('equipment.tab.appliancesCount', { count: appliances.length }) },
          ]}
          value={tab}
          onChange={(next) => onNavigate(next === 'appliances' ? APPLIANCES_ROUTE : EQUIPMENT_ROUTE)}
        >
          <div className="cx-eq-section" data-testid={`equipment-tab-${tab}`}>
            {tab === 'screens' ? (
              <ScreensTab
                devices={casa.devices}
                failed={casa.failed}
                outdated={casa.agent ? !casa.agent.available : false}
                thisDeviceId={casa.agent?.deviceId ?? ''}
                thisDeviceEnabled={casa.agent?.enabled ?? false}
                isAdmin={isAdmin}
                now={now}
                factsOf={factsOf}
                onOpen={(deviceId) => onNavigate(screenRoute(deviceId))}
                onOpenThisDevice={() => onNavigate(THIS_DEVICE_ROUTE)}
                onMessage={(deviceId) => setMessage({ to: deviceId })}
                onCommand={command}
                onForget={(deviceIds) => void forget(deviceIds)}
              />
            ) : (
              <AppliancesTab
                appliances={appliances}
                hiddenAppliances={hiddenAppliances}
                areas={areas}
                states={states}
                consumableDates={consumableDates}
                run={run}
                isAdmin={props.canConfigure}
                onOpen={(applianceId) => onNavigate(applianceRoute(applianceId))}
                onShow={(applianceId) => void settings.setHidden(applianceId, false)}
                onOpenTypes={() => onNavigate(PROFILES_ROUTE)}
              />
            )}
            {settings.saveFailed ? <p className="cx-eq-error" role="alert">{t('equipment.appliances.saveFailed')}</p> : null}
          </div>
        </Tabs>
      </div>
      {messageDialog}
    </div>
  );
}
