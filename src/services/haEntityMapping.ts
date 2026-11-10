import type { HassEntities } from 'home-assistant-js-websocket';
import type { HaEntityStateMap } from '../types/ha';
import { translateMediaPlayerState } from '../utils/mediaPlayerState';
import {
  resolveEntityPicture,
  toForecastEntries,
  toNumberOrUndefined,
  toNumberTuple2,
  toNumberTuple3,
  toNumberTuple4,
  toNumberTuple5,
  toPercentFromBrightness,
  toPercentFromUnitRange,
  toStringArrayOrUndefined,
  toStringOrUndefined,
  toTimestampMsOrUndefined,
} from './haAttributeReaders';

/**
 * Home Assistant's states as Casa UI keeps them: one record per entity with
 * the few values each kind of card reads (a brightness in percent, a target
 * temperature, what a player is playing) next to the raw attributes. Both
 * transports pass every state through here before it reaches the store.
 */
export function mapHassEntities(
  entities: HassEntities,
  hassUrl: string,
  previousStates?: HaEntityStateMap,
): HaEntityStateMap {
  const nextStates: HaEntityStateMap = {};

  Object.entries(entities).forEach(([entityId, entity]) => {
    const domain = entityId.split('.')[0];
    const attributes = entity.attributes as Record<string, unknown>;
    const entityMeta = entity as {
      last_changed?: string;
      last_updated?: string;
    };
    const rawAttributes = {
      ...attributes,
      __entity_id: entityId,
      __last_changed: entityMeta.last_changed,
      __last_updated: entityMeta.last_updated,
    } as Record<string, unknown>;
    const friendlyName = toStringOrUndefined(rawAttributes.friendly_name);
    const mediaTitle = toStringOrUndefined(attributes.media_title);
    const mediaArtist = toStringOrUndefined(attributes.media_artist);
    const mediaAlbumArtist = toStringOrUndefined(attributes.media_album_artist);
    const mediaAlbumName = toStringOrUndefined(attributes.media_album_name);
    const mediaChannel = toStringOrUndefined(attributes.media_channel);
    const mediaContentId = toStringOrUndefined(attributes.media_content_id);
    const mediaContentType = toStringOrUndefined(attributes.media_content_type);
    const mediaEpisode = toStringOrUndefined(attributes.media_episode);
    const mediaImageHash = toStringOrUndefined(attributes.media_image_hash);
    const mediaImageRemotelyAccessible =
      typeof attributes.media_image_remotely_accessible === 'boolean'
        ? attributes.media_image_remotely_accessible
        : undefined;
    const mediaImageUrl = resolveEntityPicture(hassUrl, toStringOrUndefined(attributes.media_image_url));
    const mediaImageLocalUrl = resolveEntityPicture(hassUrl, toStringOrUndefined(attributes.entity_picture_local));
    const mediaPlaylist = toStringOrUndefined(attributes.media_playlist);
    const mediaSeason = toStringOrUndefined(attributes.media_season);
    const mediaSeriesTitle = toStringOrUndefined(attributes.media_series_title);
    const mediaTrack = toNumberOrUndefined(attributes.media_track);
    const appId = toStringOrUndefined(attributes.app_id);
    const appName = toStringOrUndefined(attributes.app_name);
    const source = toStringOrUndefined(attributes.source);
    const sourceList = toStringArrayOrUndefined(attributes.source_list);
    const soundMode = toStringOrUndefined(attributes.sound_mode);
    const soundModeList = toStringArrayOrUndefined(attributes.sound_mode_list);
    const groupMembers = toStringArrayOrUndefined(attributes.group_members);
    const mediaDeviceClass = toStringOrUndefined(attributes.device_class);
    const unitOfMeasurement = toStringOrUndefined(attributes.unit_of_measurement);
    const weatherTemperatureUnit =
      toStringOrUndefined(attributes.temperature_unit) ??
      toStringOrUndefined(attributes.native_temperature_unit);
    const picture = toStringOrUndefined(attributes.entity_picture);
    const numericValue = toNumberOrUndefined(entity.state);

    const weatherTemperature =
      toNumberOrUndefined(attributes.current_temperature) ??
      toNumberOrUndefined(attributes.native_current_temperature) ??
      toNumberOrUndefined(attributes.temperature) ??
      toNumberOrUndefined(attributes.native_temperature);
    const weatherPrecipitation =
      toNumberOrUndefined(attributes.precipitation_probability) ??
      toNumberOrUndefined(attributes.precipitation) ??
      toNumberOrUndefined(attributes.rain_probability);
    const weatherWindSpeed =
      toNumberOrUndefined(attributes.wind_speed) ??
      toNumberOrUndefined(attributes.native_wind_speed);
    const weatherHumidity =
      toNumberOrUndefined(attributes.humidity) ??
      toNumberOrUndefined(attributes.relative_humidity);
    const weatherForecast =
      toForecastEntries(attributes.forecast) ??
      toForecastEntries(attributes.daily_forecast) ??
      toForecastEntries(attributes.hourly_forecast) ??
      toForecastEntries(attributes.forecast_daily) ??
      toForecastEntries(attributes.forecast_hourly);
    const currentTemperature =
      domain === 'weather'
        ? weatherTemperature
        : toNumberOrUndefined(attributes.current_temperature);
    const targetTemperature =
      domain === 'climate'
        ? toNumberOrUndefined(attributes.temperature) ??
          toNumberOrUndefined(attributes.target_temperature) ??
          toNumberOrUndefined(attributes.target_temp) ??
          toNumberOrUndefined(attributes.setpoint)
        : undefined;
    const unit = unitOfMeasurement ?? (domain === 'weather' ? weatherTemperatureUnit : undefined);
    const brightness = toPercentFromBrightness(attributes.brightness);
    const mediaPosition = toNumberOrUndefined(attributes.media_position);
    const mediaDuration = toNumberOrUndefined(attributes.media_duration);
    const previousMediaState = previousStates?.[entityId];
    const explicitMediaPositionUpdatedAt = toTimestampMsOrUndefined(attributes.media_position_updated_at);
    const mediaPositionUpdatedAt =
      explicitMediaPositionUpdatedAt ??
      (mediaPosition === undefined
        ? undefined
        : previousMediaState?.mediaPosition === mediaPosition && previousMediaState.mediaPositionUpdatedAt !== undefined
          ? previousMediaState.mediaPositionUpdatedAt
          : Date.now());
    const hvacMode = toStringOrUndefined(attributes.hvac_mode);
    const hvacModes = toStringArrayOrUndefined(attributes.hvac_modes);
    const hvacAction = toStringOrUndefined(attributes.hvac_action);
    const minTemp = toNumberOrUndefined(attributes.min_temp);
    const maxTemp = toNumberOrUndefined(attributes.max_temp);
    const targetTempStep = toNumberOrUndefined(attributes.target_temp_step);
    const targetTempLow = toNumberOrUndefined(attributes.target_temp_low);
    const targetTempHigh = toNumberOrUndefined(attributes.target_temp_high);
    const precision = toNumberOrUndefined(attributes.precision);
    const currentHumidity = toNumberOrUndefined(attributes.current_humidity);
    const targetHumidity = toNumberOrUndefined(attributes.humidity);
    const minHumidity = toNumberOrUndefined(attributes.min_humidity);
    const maxHumidity = toNumberOrUndefined(attributes.max_humidity);
    const targetHumidityStep = toNumberOrUndefined(attributes.target_humidity_step);
    const presetMode = toStringOrUndefined(attributes.preset_mode);
    const presetModes = toStringArrayOrUndefined(attributes.preset_modes);
    const swingMode = toStringOrUndefined(attributes.swing_mode);
    const swingModes = toStringArrayOrUndefined(attributes.swing_modes);
    const swingHorizontalMode = toStringOrUndefined(attributes.swing_horizontal_mode);
    const swingHorizontalModes = toStringArrayOrUndefined(attributes.swing_horizontal_modes);
    const fanMode = toStringOrUndefined(attributes.fan_mode);
    const fanModes = toStringArrayOrUndefined(attributes.fan_modes);
    const volumeLevel = toPercentFromUnitRange(attributes.volume_level);
    const mediaMuted = typeof attributes.is_volume_muted === 'boolean' ? attributes.is_volume_muted : undefined;
    const volumeStep = toNumberOrUndefined(attributes.volume_step);
    const supportedFeatures = toNumberOrUndefined(attributes.supported_features);
    const colorMode = toStringOrUndefined(attributes.color_mode);
    const supportedColorModes = toStringArrayOrUndefined(attributes.supported_color_modes);
    const hsColor = toNumberTuple2(attributes.hs_color);
    const rgbColor = toNumberTuple3(attributes.rgb_color);
    const rgbwColor = toNumberTuple4(attributes.rgbw_color);
    const rgbwwColor = toNumberTuple5(attributes.rgbww_color);
    const xyColor = toNumberTuple2(attributes.xy_color);
    const colorTempKelvin = toNumberOrUndefined(attributes.color_temp_kelvin);
    const minColorTempKelvin = toNumberOrUndefined(attributes.min_color_temp_kelvin);
    const maxColorTempKelvin = toNumberOrUndefined(attributes.max_color_temp_kelvin);
    const effect = toStringOrUndefined(attributes.effect);
    const effectList = toStringArrayOrUndefined(attributes.effect_list);
    const progress =
      mediaPosition !== undefined && mediaDuration !== undefined && mediaDuration > 0
        ? Math.max(0, Math.min(100, Math.round((mediaPosition / mediaDuration) * 100)))
        : undefined;

    const isOnOffEntity = entity.state === 'on' || entity.state === 'off';
    const toggleOn = isOnOffEntity ? entity.state === 'on' : undefined;
    const stateLabel = domain === 'media_player' ? translateMediaPlayerState(entity.state) : hvacAction ?? entity.state;

    const mediaSecondary = mediaTitle ? `${mediaTitle}${mediaArtist ? ` - ${mediaArtist}` : ''}` : undefined;
    const fallbackSecondary = friendlyName ?? (unit ? `${entity.state} ${unit}` : undefined);

    nextStates[entityId] = {
      state: entity.state,
      secondary: mediaSecondary ?? fallbackSecondary,
      numericValue,
      imageUrl: resolveEntityPicture(hassUrl, picture),
      supportedFeatures: supportedFeatures !== undefined ? Math.round(supportedFeatures) : undefined,
      rawAttributes,
      unit,
      targetValue: targetTemperature,
      currentValue: currentTemperature,
      brightness,
      toggleOn,
      progress,
      stateLabel,
      nowPlaying: mediaTitle,
      mediaTitle,
      mediaArtist,
      mediaAlbumArtist,
      mediaAlbumName,
      mediaChannel,
      mediaContentId,
      mediaContentType,
      mediaPosition,
      mediaDuration,
      mediaPositionUpdatedAt,
      mediaEpisode,
      mediaImageHash,
      mediaImageRemotelyAccessible,
      mediaImageUrl,
      mediaImageLocalUrl,
      mediaPlaylist,
      mediaSeason,
      mediaSeriesTitle,
      mediaTrack,
      appId,
      appName,
      source,
      sourceList,
      soundMode,
      soundModeList,
      groupMembers,
      mediaDeviceClass,
      forecast: domain === 'weather' ? weatherForecast : undefined,
      precipitation: domain === 'weather' ? weatherPrecipitation : undefined,
      windSpeed: domain === 'weather' ? weatherWindSpeed : undefined,
      humidity: domain === 'weather' ? weatherHumidity : undefined,
      hvacMode,
      hvacModes,
      hvacAction,
      minTemp,
      maxTemp,
      targetTempStep,
      targetTempLow,
      targetTempHigh,
      precision,
      currentHumidity,
      targetHumidity,
      minHumidity,
      maxHumidity,
      targetHumidityStep,
      presetMode,
      presetModes,
      swingMode,
      swingModes,
      swingHorizontalMode,
      swingHorizontalModes,
      fanMode,
      fanModes,
      volumeLevel,
      mediaMuted,
      volumeStep,
      colorMode,
      supportedColorModes,
      hsColor,
      rgbColor,
      rgbwColor,
      rgbwwColor,
      xyColor,
      colorTempKelvin,
      minColorTempKelvin,
      maxColorTempKelvin,
      effect,
      effectList,
      color_mode: colorMode,
      supported_color_modes: supportedColorModes,
      hs_color: hsColor,
      rgb_color: rgbColor,
      rgbw_color: rgbwColor,
      rgbww_color: rgbwwColor,
      xy_color: xyColor,
      color_temp_kelvin: colorTempKelvin,
      min_color_temp_kelvin: minColorTempKelvin,
      max_color_temp_kelvin: maxColorTempKelvin,
      effect_list: effectList,
    };
  });

  return nextStates;
}
