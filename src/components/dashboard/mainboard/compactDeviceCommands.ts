import type { CompactDeviceCommands } from '../../../compact/detail/CompactDeviceSheet';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import { resolveAlarmArmServiceByMode } from './securityCommandModel';
import type { DeviceCommands } from './useDeviceCommands';

/**
 * What each control of the compact detail does for the open card: the same
 * commands the tiles use, bound to that card.
 */
export function buildCompactDeviceCommands({
  widget,
  commands,
  callHaService,
  vacuumAreas,
  storedLockCode,
  cameraPtzEntityIds,
}: {
  widget: Widget;
  commands: DeviceCommands;
  callHaService: (domain: string, service: string, serviceData: Record<string, unknown>) => Promise<boolean>;
  vacuumAreas: NonNullable<CompactDeviceCommands['vacuum']>['areas'];
  storedLockCode: string | undefined;
  cameraPtzEntityIds: string[];
}): CompactDeviceCommands {
  const { light, fan, climate, cover, media, vacuum, security, camera, deviceCommands } = commands;
  const entityId = widget.entityId;
  return {
    climate: {
      onSetpoint: (value) => climate.setClimateTargetTemp(value, widget),
      onPower: () => climate.toggleClimatePower(widget),
      onMode: (mode) => climate.setClimateMode(mode, widget),
      onFanMode: (mode) => climate.setClimateFanMode(mode, widget),
      onPreset: (preset) => climate.setClimatePresetMode(preset, widget),
      onSwing: (swing) => climate.setClimateSwingMode(swing, widget),
      onSwingHorizontal: (swing) => climate.setClimateSwingHorizontalMode(swing, widget),
      onHumidity: (value) => climate.setClimateTargetHumidity(value, widget),
      onRange: (low, high) => climate.setClimateTargetRange(low, high, widget),
    },
    light: {
      onPower: () => light.toggleLightEntity(widget),
      onBrightness: (percent) => light.handleWidgetBrightnessChange(widget, percent),
      // Acts on the open light: the selected widget is the active one.
      onColorTemp: (kelvin) => light.setLightColorTemp(kelvin),
      onColor: (hs) => light.setLightHsColor(hs, undefined, widget),
      onEffect: (effect) => light.setLightEffect(effect),
    },
    fan: {
      onPower: () => fan.toggleFan(widget),
      onSpeed: (percent) => fan.setFanSpeed(percent, widget),
      onPreset: (preset) => fan.setFanPresetMode(preset, widget),
      onDirection: (direction) => fan.setFanDirection(direction, widget),
      onOscillate: (oscillating) => fan.setFanOscillating(oscillating, widget),
    },
    cover: {
      onOpen: () => cover.openCover(widget),
      onStop: () => cover.stopCover(widget),
      onClose: () => cover.closeCover(widget),
      onPosition: (position) => cover.setCoverPosition(position, widget),
      onTilt: (position) => cover.setCoverTiltPosition(position, widget),
      onTiltOpen: () => cover.openCoverTilt(widget),
      onTiltClose: () => cover.closeCoverTilt(widget),
      onTiltStop: () => cover.stopCoverTilt(widget),
    },
    media: {
      onPlayPause: () => media.toggleMediaPlayback(widget),
      onPrevious: () => media.previousMediaTrack(widget),
      onNext: () => media.nextMediaTrack(widget),
      onVolume: (percent) => media.setMediaVolume(percent),
      onPower: () => media.toggleMediaPower(),
      onSource: (source) => {
        void callHaService('media_player', 'select_source', { entity_id: entityId, source });
      },
      onGroup: (action) => deviceCommands.groupMedia(action),
      // Mute acts on the open player, which is the selected card.
      onMute: () => media.toggleMediaMute(),
      onShuffle: () => media.toggleMediaShuffle(widget),
      onRepeat: () => media.cycleMediaRepeatMode(widget),
      onSoundMode: (mode) => media.selectMediaSoundMode(mode, widget),
    },
    toggleSwitch: () => light.toggleSwitchEntity(widget),
    toggleRelated: (relatedEntityId, next) => commands.toggleMicroWidgetEntity(relatedEntityId, next),
    vacuum: {
      onStart: () => vacuum.startVacuum(widget),
      onPause: () => vacuum.pauseVacuum(widget),
      onStop: () => vacuum.stopVacuum(widget),
      onDock: () => vacuum.returnVacuumToBase(widget),
      onLocate: () => vacuum.locateVacuum(widget),
      onFanSpeed: (speed) => vacuum.setVacuumFanSpeed(speed, widget),
      onSpot: () => vacuum.cleanVacuumSpot(widget),
      areas: vacuumAreas,
      onCleanAreas: (areaIds) => vacuum.cleanVacuumArea(areaIds, widget),
    },
    action: {
      onRun: () => deviceCommands.runAction(entityId),
      onStop: () => void deviceCommands.stopScript(entityId),
      onSetValue: (valueEntityId, value) => deviceCommands.setNumber(valueEntityId, value),
    },
    number: { onValue: (value) => void deviceCommands.setNumber(entityId, value) },
    select: { onOption: (option) => void deviceCommands.selectOption(entityId, option) },
    humidifier: {
      onPower: () => void deviceCommands.toggleHumidifier(entityId),
      onHumidity: (value) => void deviceCommands.setHumidity(entityId, value),
      onMode: (mode) => void deviceCommands.setHumidifierMode(entityId, mode),
    },
    waterHeater: {
      onPower: () => void deviceCommands.toggleWaterHeater(entityId),
      onTemperature: (value) => void deviceCommands.setWaterTemperature(entityId, value),
      onOperationMode: (mode) => void deviceCommands.setOperationMode(entityId, mode),
      onAwayMode: (away) => void deviceCommands.setAwayMode(entityId, away),
    },
    valve: {
      onOpen: () => void deviceCommands.openValve(entityId),
      onClose: () => void deviceCommands.closeValve(entityId),
      onStop: () => void deviceCommands.stopValve(entityId),
      onPosition: (position) => void deviceCommands.setValvePosition(entityId, position),
    },
    siren: {
      onTurnOn: (tone) => void deviceCommands.sirenOn(entityId, tone),
      onTurnOff: () => void deviceCommands.sirenOff(entityId),
    },
    related: {
      onSelect: (relatedEntityId, option) => void deviceCommands.selectOption(relatedEntityId, option),
      onValue: (relatedEntityId, value) => void deviceCommands.setNumber(relatedEntityId, value),
      onPress: (relatedEntityId) => void deviceCommands.runAction(relatedEntityId),
    },
    // The calls the full lock panel makes: unlocking and opening ask for
    // the code or a device confirmation whenever the card or a stored code
    // requires it; locking sends the stored code, as the panel did.
    lock: {
      onLock: () => security.lockDoor(storedLockCode?.trim() || undefined, widget),
      onUnlock: () => void security.unlockDoorFromContext(),
      onOpen: () => void security.openDoorFromContext(),
    },
    // The alarm flow with its keypad and device confirmation, required
    // per action by the panel's code settings and the card's own.
    alarm: {
      onArm: (mode) => void security.requestAlarmQuickAction(resolveAlarmArmServiceByMode(mode), widget),
      onDisarm: () => void security.requestAlarmQuickAction('alarm_disarm', widget),
      // Confirmed in the detail first; the panel's code, if it needs one,
      // is still asked for by the same flow.
      onTrigger: () => void security.requestAlarmQuickAction('alarm_trigger', widget),
    },
    // Pan and tilt through Home Assistant's service (ONVIF); a camera
    // with direction buttons presses them through `related` instead.
    camera: {
      supportsPtzService: cameraPtzEntityIds.includes(entityId),
      onPtzMove: (direction) => camera.moveCameraPtz(direction, entityId),
      onPtzStop: () => camera.stopCameraPtz(entityId),
    },
  };
}

/**
 * Compact Home: the tile's icon well switches the device, whatever its kind.
 * What must be deliberate (a garage door, a gas valve, unlocking, sounding a
 * siren) opens the detail instead.
 */
export function toggleTileDevice(
  widget: Widget,
  {
    entity,
    commands,
    openWidgetDetail,
  }: {
    entity: HaEntityState | undefined;
    commands: Pick<DeviceCommands, 'light' | 'fan' | 'climate' | 'cover' | 'media' | 'vacuum' | 'deviceCommands'>;
    openWidgetDetail: (widget: Widget) => void;
  },
) {
  const { light, fan, climate, cover, media, vacuum, deviceCommands } = commands;
  switch (widget.kind) {
    case 'light':
      light.toggleLightEntity(widget);
      return;
    case 'switch':
      light.toggleSwitchEntity(widget);
      return;
    case 'fan':
      fan.toggleFan(widget);
      return;
    case 'climate':
      climate.toggleClimatePower(widget);
      return;
    case 'media':
      // Turns a player on when it is off, otherwise plays or pauses it.
      media.toggleMediaPlayback(widget);
      return;
    case 'cover': {
      // A garage door or a gate is not moved by a stray tap: its detail
      // opens, where the action is deliberate. Blinds keep the quick toggle.
      const deviceClass = entity?.rawAttributes?.device_class;
      if (deviceClass === 'garage' || deviceClass === 'gate' || deviceClass === 'door') {
        openWidgetDetail(widget);
        return;
      }
      // A cover on its way stops on a tap; reversing it would make one
      // gesture mean "open" and "close" within the same second.
      if (entity?.state === 'opening' || entity?.state === 'closing') {
        cover.stopCover(widget);
      } else if (entity?.state === 'open') {
        cover.closeCover(widget);
      } else {
        cover.openCover(widget);
      }
      return;
    }
    case 'valve': {
      if (entity?.rawAttributes?.device_class === 'gas') {
        openWidgetDetail(widget);
        return;
      }
      // False when it is moving and cannot stop: the detail shows what it can do.
      if (!deviceCommands.toggleValve(widget.entityId)) openWidgetDetail(widget);
      return;
    }
    case 'action':
      void deviceCommands.runAction(widget.entityId);
      return;
    case 'humidifier':
      void deviceCommands.toggleHumidifier(widget.entityId);
      return;
    case 'water_heater':
      void deviceCommands.toggleWaterHeater(widget.entityId);
      return;
    case 'lock':
      // Never unlock from the tile's icon: the lock panel asks for the code
      // or a confirmation. Locking would be harmless, but one gesture that
      // sometimes locks and sometimes unlocks is exactly the risk.
      openWidgetDetail(widget);
      return;
    case 'vacuum':
      vacuum.toggleVacuumStartPause(widget);
      return;
    case 'siren':
      // The icon only silences a siren that sounds; sounding one is a
      // deliberate button in its detail.
      if (entity?.state === 'on') void deviceCommands.sirenOff(widget.entityId);
      else openWidgetDetail(widget);
      return;
    default:
      openWidgetDetail(widget);
  }
}
