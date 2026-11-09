// How the Rooms page names an entity and its state in the section editor: the
// friendly name, the label and icon of its domain, and its state in words of
// the user's language.
import {
  Blinds,
  Fan,
  Gauge,
  Layers,
  Lightbulb,
  Lock,
  Music2,
  Play,
  Power,
  Thermometer,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HaEntityState } from '../../types/ha';
import { normalizeMediaPlayerStateKey } from '../../utils/mediaPlayerState';
import { getEntityNumericValue } from './entityStateModel';
import { toTitleCase } from './roomTextModel';

export function getEntityFriendlyName(entityId: string, state?: HaEntityState) {
  const friendly = state?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim().length > 0) {
    return friendly.trim();
  }
  const fallback = entityId.split('.').at(1) ?? entityId;
  return toTitleCase(fallback);
}

export function formatDomainLabel(domain: string, rt: RoomsTranslator) {
  if (domain === 'media_player') return rt('domainMedia');
  if (domain === 'binary_sensor' || domain === 'sensor') return rt('domainSensor');
  if (domain === 'input_boolean' || domain === 'switch') return rt('domainSwitch');
  if (domain === 'light') return rt('domainLight');
  if (domain === 'climate') return rt('domainClimate');
  if (domain === 'fan') return rt('domainFan');
  if (domain === 'lock') return rt('domainLock');
  if (domain === 'camera') return rt('domainCamera');
  if (domain === 'cover') return rt('domainCover');
  if (domain === 'weather') return rt('domainWeather');
  if (domain === 'scene') return rt('domainScene');
  return toTitleCase(domain);
}

export function iconForDomain(domain: string): LucideIcon {
  if (domain === 'light') return Lightbulb;
  if (domain === 'climate') return Thermometer;
  if (domain === 'media_player') return Music2;
  if (domain === 'switch' || domain === 'input_boolean') return Power;
  if (domain === 'fan') return Fan;
  if (domain === 'sensor' || domain === 'binary_sensor') return Gauge;
  if (domain === 'lock') return Lock;
  if (domain === 'camera') return Video;
  if (domain === 'cover') return Blinds;
  if (domain === 'scene' || domain === 'script') return Play;
  return Layers;
}

function translateEntityStateValue(domain: string, value: string, rt: RoomsTranslator) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'unavailable') return rt('unavailable');
  if (normalized === 'unknown') return rt('unknown');
  if (domain === 'light') {
    if (normalized === 'on') return rt('stateOnFeminine');
    if (normalized === 'off') return rt('stateOffFeminine');
  }
  if (domain === 'switch' || domain === 'input_boolean') {
    if (normalized === 'on') return rt('stateOnMasculine');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  // Masculine, to agree with the noun every locale uses for the domain:
  // Ventilatore, Ventilateur, Ventilator.
  if (domain === 'fan') {
    if (normalized === 'on') return rt('stateOnMasculine');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  if (domain === 'media_player') {
    const mediaState = normalizeMediaPlayerStateKey(value);
    const mediaStateKeys = { playing: 'statePlaying', paused: 'statePaused', idle: 'stateInactive', buffering: 'stateBuffering', on: 'stateOnMasculine', off: 'stateOffMasculine', standby: 'stateStandby', unavailable: 'unavailable', unknown: 'unknown' } as const;
    return rt(mediaStateKeys[mediaState]);
  }
  if (domain === 'cover') {
    if (normalized === 'open') return rt('stateOpen');
    if (normalized === 'closed') return rt('stateClosed');
    if (normalized === 'opening') return rt('stateOpening');
    if (normalized === 'closing') return rt('stateClosing');
  }
  if (domain === 'lock') {
    if (normalized === 'locked') return rt('stateLocked');
    if (normalized === 'unlocked') return rt('stateUnlocked');
    if (normalized === 'open') return rt('stateOpen');
  }
  if (domain === 'binary_sensor') {
    if (normalized === 'on') return rt('stateActive');
    if (normalized === 'off') return rt('stateInactive');
  }
  if (domain === 'climate') {
    if (normalized === 'heat') return rt('stateHeating');
    if (normalized === 'cool') return rt('stateCooling');
    if (normalized === 'dry') return rt('stateDrying');
    if (normalized === 'fan_only') return rt('stateFanOnly');
    if (normalized === 'auto') return rt('stateAutomatic');
    if (normalized === 'off') return rt('stateOffMasculine');
  }
  return null;
}

export function formatEntityStateLabel(entityId: string, entity: HaEntityState | undefined, rt: RoomsTranslator) {
  const domain = entityId.split('.')[0]!;
  const stateLabel = `${entity?.stateLabel ?? ''}`.trim();
  const rawState = `${entity?.state ?? ''}`.trim();
  const translatedStateLabel = translateEntityStateValue(domain, stateLabel, rt);
  if (translatedStateLabel) {
    return translatedStateLabel;
  }
  const translatedRawState = translateEntityStateValue(domain, rawState, rt);
  if (translatedRawState) {
    return translatedRawState;
  }
  if (stateLabel) {
    return stateLabel;
  }
  if (domain === 'media_player') {
    const title = `${entity?.mediaTitle ?? entity?.nowPlaying ?? ''}`.trim();
    const artist = `${entity?.mediaArtist ?? ''}`.trim();
    if (title && artist) {
      return `${title} - ${artist}`;
    }
    if (title) {
      return title;
    }
  }
  const secondary = `${entity?.secondary ?? ''}`.trim();
  if (secondary) {
    return secondary;
  }
  const numericValue = getEntityNumericValue(entity);
  const unit = `${entity?.unit ?? entity?.rawAttributes?.unit_of_measurement ?? ''}`.trim();
  if (numericValue !== undefined) {
    const formattedValue = Number.isInteger(numericValue) ? `${numericValue}` : numericValue.toFixed(1);
    return unit ? `${formattedValue} ${unit}` : formattedValue;
  }
  if (!rawState) {
    return rt('stateUnavailable');
  }
  return toTitleCase(rawState);
}
