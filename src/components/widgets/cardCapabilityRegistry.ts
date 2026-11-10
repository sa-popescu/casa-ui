// The capability of every widget kind, by kind. Each kind's own sizes and
// variant rules live in ./cardCapabilities; this file only looks them up.

import type { WidgetKind } from '../../types/dashboardModels';
import { ALARM_CARD_CAPABILITY } from './cardCapabilities/alarmCardCapability';
import { CAMERA_CARD_CAPABILITY } from './cardCapabilities/cameraCardCapability';
import type {
  CardCapability,
  CardDisplayVariantContext,
  CardLayoutVariant,
  StaticCardCapability,
} from './cardCapabilities/cardCapabilityTypes';
import { CLIMATE_CARD_CAPABILITY } from './cardCapabilities/climateCardCapability';
import { COVER_CARD_CAPABILITY } from './cardCapabilities/coverCardCapability';
import { FAN_CARD_CAPABILITY } from './cardCapabilities/fanCardCapability';
import { LIGHT_CARD_CAPABILITY } from './cardCapabilities/lightCardCapability';
import { LOCK_CARD_CAPABILITY } from './cardCapabilities/lockCardCapability';
import { MEDIA_CARD_CAPABILITY } from './cardCapabilities/mediaCardCapability';
import { MEMBERS_CARD_CAPABILITY } from './cardCapabilities/membersCardCapability';
import { SENSOR_CARD_CAPABILITY } from './cardCapabilities/sensorCardCapability';
import { SWITCH_CARD_CAPABILITY } from './cardCapabilities/switchCardCapability';
import { VACUUM_CARD_CAPABILITY } from './cardCapabilities/vacuumCardCapability';
import type { WidgetDisplayVariant } from './widgetDisplayVariant';

export function resolveCardLayoutVariant(
  capability: CardCapability,
  displayVariant: WidgetDisplayVariant,
): CardLayoutVariant {
  const exactOption = capability.variants.find(
    (option) => option.previewVariant === displayVariant,
  );
  if (exactOption) return exactOption.id;
  if (displayVariant === 'full') return 'expanded';
  if (displayVariant === 'mini') return 'mini';
  return 'standard';
}

// The compact-only kinds have no card of their own on the old canvas; where
// that canvas still sizes one (the edit preview), it is sized as a switch.
function compactOnlyCapability(kind: WidgetKind): StaticCardCapability {
  return { ...SWITCH_CARD_CAPABILITY, kind };
}

const CARD_CAPABILITY_REGISTRY: Record<WidgetKind, CardCapability> = {
  action: compactOnlyCapability('action'),
  number: compactOnlyCapability('number'),
  select: compactOnlyCapability('select'),
  humidifier: compactOnlyCapability('humidifier'),
  water_heater: compactOnlyCapability('water_heater'),
  valve: compactOnlyCapability('valve'),
  siren: compactOnlyCapability('siren'),
  sensor: SENSOR_CARD_CAPABILITY,
  light: LIGHT_CARD_CAPABILITY,
  switch: SWITCH_CARD_CAPABILITY,
  climate: CLIMATE_CARD_CAPABILITY,
  alarm: ALARM_CARD_CAPABILITY,
  lock: LOCK_CARD_CAPABILITY,
  cover: COVER_CARD_CAPABILITY,
  fan: FAN_CARD_CAPABILITY,
  media: MEDIA_CARD_CAPABILITY,
  camera: CAMERA_CARD_CAPABILITY,
  vacuum: VACUUM_CARD_CAPABILITY,
  members: MEMBERS_CARD_CAPABILITY,
};

export function getCardCapability(kind: WidgetKind): CardCapability {
  return CARD_CAPABILITY_REGISTRY[kind];
}

export function resolveCardDisplayVariant(
  kind: WidgetKind,
  context: CardDisplayVariantContext,
): WidgetDisplayVariant {
  return getCardCapability(kind).resolveDisplayVariant(context);
}
