import type { CameraPtzDirection } from '../../camera/CameraPtzJoystick';
import type { MockEntityStateMap } from '../../../types/ha';
import {
  normalizeLookupToken,
  toBoolean,
  toTrimmedString,
} from './mainBoardValueUtils';

export const CAMERA_PTZ_SERVICE_CANDIDATES = [
  { domain: 'onvif', service: 'ptz' },
  { domain: 'camera', service: 'onvif_ptz' },
  { domain: 'camera', service: 'ptz' },
] as const;
export const CAMERA_PTZ_DIRECTION_VECTORS: Record<
  CameraPtzDirection,
  { pan: number; tilt: number; movement: string }
> = {
  up: { pan: 0, tilt: 1, movement: 'up' },
  down: { pan: 0, tilt: -1, movement: 'down' },
  left: { pan: -1, tilt: 0, movement: 'left' },
  right: { pan: 1, tilt: 0, movement: 'right' },
  up_left: { pan: -1, tilt: 1, movement: 'up_left' },
  up_right: { pan: 1, tilt: 1, movement: 'up_right' },
  down_left: { pan: -1, tilt: -1, movement: 'down_left' },
  down_right: { pan: 1, tilt: -1, movement: 'down_right' },
};

export type HaServiceRegistry = Record<string, Record<string, Record<string, unknown>>>;

export type CameraPtzServiceTarget = {
  domain: string;
  service: string;
  fields: Set<string>;
};

export type CameraPtzButtonMap = Partial<Record<CameraPtzDirection, string>>;

function findHaServiceEntry(
  serviceRegistry: HaServiceRegistry | null | undefined,
  domain: string,
  service: string,
) {
  if (!serviceRegistry || typeof serviceRegistry !== 'object') {
    return null;
  }
  const domainEntry =
    serviceRegistry[domain] ??
    Object.entries(serviceRegistry).find(([key]) => key.trim().toLowerCase() === domain)?.[1];
  if (!domainEntry || typeof domainEntry !== 'object') {
    return null;
  }
  const typedDomainEntry = domainEntry as Record<string, unknown>;
  const serviceEntry =
    typedDomainEntry[service] ??
    Object.entries(typedDomainEntry).find(([key]) => key.trim().toLowerCase() === service)?.[1];
  return serviceEntry && typeof serviceEntry === 'object' ? (serviceEntry as Record<string, unknown>) : null;
}

export function resolveCameraPtzServiceTarget(
  serviceRegistry: HaServiceRegistry | null | undefined,
): CameraPtzServiceTarget | null {
  for (const candidate of CAMERA_PTZ_SERVICE_CANDIDATES) {
    const serviceEntry = findHaServiceEntry(serviceRegistry, candidate.domain, candidate.service);
    if (!serviceEntry) {
      continue;
    }
    const rawFields = serviceEntry.fields;
    const fieldNames = rawFields && typeof rawFields === 'object' ? Object.keys(rawFields) : [];
    return {
      domain: candidate.domain,
      service: candidate.service,
      fields: new Set(fieldNames.map((field) => field.trim().toLowerCase())),
    };
  }
  return null;
}

function resolveCameraPtzHint(rawAttributes: Record<string, unknown> | undefined) {
  if (!rawAttributes) {
    return undefined;
  }
  const explicitKeys = [
    'supports_ptz',
    'ptz_supported',
    'ptz_support',
    'ptz_enabled',
    'can_pan_tilt',
    'can_pan_tilt_zoom',
  ];
  for (const key of explicitKeys) {
    const parsed = toBoolean(rawAttributes[key]);
    if (parsed !== undefined) {
      return parsed;
    }
  }
  const stringCandidates = [
    toTrimmedString(rawAttributes.supported_features),
    toTrimmedString(rawAttributes.capabilities),
    toTrimmedString(rawAttributes.features),
  ];
  if (stringCandidates.some((value) => (value ?? '').toLowerCase().includes('ptz'))) {
    return true;
  }
  for (const source of [
    rawAttributes.features,
    rawAttributes.capabilities,
    rawAttributes.supported_features_list,
    rawAttributes.supported_capabilities,
  ]) {
    if (Array.isArray(source) && source.some((entry) => (toTrimmedString(entry) ?? '').toLowerCase().includes('ptz'))) {
      return true;
    }
  }
  if (Array.isArray(rawAttributes.ptz_presets) && rawAttributes.ptz_presets.length > 0) {
    return true;
  }
  if (rawAttributes.ptz && typeof rawAttributes.ptz === 'object') {
    return true;
  }
  return Object.keys(rawAttributes).some((key) => key.trim().toLowerCase().includes('ptz')) || undefined;
}

export function resolveCameraSupportsPtz(
  entityId: string | undefined,
  rawAttributes: Record<string, unknown> | undefined,
  serviceRegistry: HaServiceRegistry | null | undefined,
) {
  const explicitHint = resolveCameraPtzHint(rawAttributes);
  if (explicitHint !== undefined) {
    return explicitHint;
  }
  const serviceTarget = resolveCameraPtzServiceTarget(serviceRegistry);
  if (!serviceTarget) {
    return false;
  }
  const normalizedEntityId = (entityId ?? '').trim().toLowerCase();
  if (!normalizedEntityId.startsWith('camera.')) {
    return false;
  }
  if (serviceTarget.domain === 'camera') {
    return true;
  }
  return [
    toTrimmedString(rawAttributes?.integration),
    toTrimmedString(rawAttributes?.platform),
    toTrimmedString(rawAttributes?.attribution),
    toTrimmedString(rawAttributes?.manufacturer),
    toTrimmedString(rawAttributes?.model),
    normalizedEntityId,
  ].some((value) => (value ?? '').toLowerCase().includes('onvif'));
}

function extractEntityObjectId(entityId: string | undefined) {
  const value = (entityId ?? '').trim().toLowerCase();
  const separator = value.indexOf('.');
  return separator <= 0 || separator >= value.length - 1 ? '' : value.slice(separator + 1);
}

function isEntityLikelyCameraRelated(
  candidateEntityId: string,
  cameraEntityId: string | undefined,
  cameraFriendlyName: string | undefined,
  candidateFriendlyName: string | undefined,
) {
  const candidateObjectId = extractEntityObjectId(candidateEntityId);
  const cameraObjectId = extractEntityObjectId(cameraEntityId);
  if (
    cameraObjectId &&
    candidateObjectId &&
    (candidateObjectId.startsWith(`${cameraObjectId}_`) ||
      candidateObjectId.includes(`_${cameraObjectId}_`) ||
      candidateObjectId === cameraObjectId)
  ) {
    return true;
  }
  const cameraNameToken = normalizeLookupToken(cameraFriendlyName);
  const candidateNameToken = normalizeLookupToken(candidateFriendlyName);
  return Boolean(cameraNameToken && candidateNameToken && candidateNameToken.includes(cameraNameToken));
}

function resolvePtzDirectionFromCandidateText(value: string) {
  const normalized = ` ${normalizeLookupToken(value)} `;
  const has = (token: string) => normalized.includes(` ${token} `);
  if ((has('ptz') && has('destra')) || has('right')) return 'right' as const;
  if ((has('ptz') && has('sinistra')) || has('left')) return 'left' as const;
  if ((has('ptz') && has('su')) || has('up') || has('alto')) return 'up' as const;
  if ((has('ptz') && has('giu')) || has('down') || has('basso')) return 'down' as const;
  return undefined;
}

export function resolveCameraPtzButtons(
  cameraEntityId: string | undefined,
  cameraFriendlyName: string | undefined,
  haStates: MockEntityStateMap,
) {
  const mapping: CameraPtzButtonMap = {};
  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('button.')) {
      return;
    }
    const candidateFriendlyName = toTrimmedString(entity.rawAttributes?.friendly_name);
    if (!isEntityLikelyCameraRelated(entityId, cameraEntityId, cameraFriendlyName, candidateFriendlyName)) {
      return;
    }
    const direction =
      resolvePtzDirectionFromCandidateText(candidateFriendlyName ?? '') ??
      resolvePtzDirectionFromCandidateText(entityId);
    if (direction && !mapping[direction]) {
      mapping[direction] = entityId;
    }
  });
  return mapping;
}

export function hasAnyCameraPtzButton(mapping: CameraPtzButtonMap) {
  return Boolean(mapping.up || mapping.down || mapping.left || mapping.right);
}

export function resolveCameraPtzButtonPressSequence(
  direction: CameraPtzDirection,
  mapping: CameraPtzButtonMap,
) {
  if (direction === 'up') return mapping.up ? [mapping.up] : [];
  if (direction === 'down') return mapping.down ? [mapping.down] : [];
  if (direction === 'left') return mapping.left ? [mapping.left] : [];
  if (direction === 'right') return mapping.right ? [mapping.right] : [];
  if (direction === 'up_left') return [mapping.up, mapping.left].filter((entry): entry is string => Boolean(entry));
  if (direction === 'up_right') return [mapping.up, mapping.right].filter((entry): entry is string => Boolean(entry));
  if (direction === 'down_left') return [mapping.down, mapping.left].filter((entry): entry is string => Boolean(entry));
  return [mapping.down, mapping.right].filter((entry): entry is string => Boolean(entry));
}

