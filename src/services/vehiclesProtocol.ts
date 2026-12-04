import type { TranslationKey } from '../i18n/translations';
import { isRecord } from '../utils/values';

/**
 * The house's cars and when their papers expire, managed from Settings ›
 * Accounts and services › Car (custom_components/casaui/vehicles.py). The
 * official checks (the vignette on portal.etoll.ro, RCA on AIDA, ITP on
 * itp.ro) all ask for a captcha, so the dates are written here and Casa UI
 * reminds the house before each one. Every command answers an administrator
 * only. The panel bridge passes them only in exactly these shapes
 * (validatePanelApiMessage here, isValidVehiclesMessage in the parent in
 * docs/home-assistant-panel-bridge.md) and the integration checks them again.
 */

export const VEHICLES_LIST_TYPE = 'casaui/vehicles/list';
export const VEHICLES_SAVE_TYPE = 'casaui/vehicles/save';
export const VEHICLES_REMOVE_TYPE = 'casaui/vehicles/remove';

export const VEHICLES_MESSAGE_TYPES = [VEHICLES_LIST_TYPE, VEHICLES_SAVE_TYPE, VEHICLES_REMOVE_TYPE] as const;
export type VehiclesMessageType = (typeof VEHICLES_MESSAGE_TYPES)[number];

/** The papers a car has, in the order the page shows them (DOCUMENT_KINDS in vehicles.py). */
export const VEHICLE_DOCUMENT_KINDS = ['rovinieta', 'rca', 'itp', 'casco', 'trusa', 'extinctor'] as const;
export type VehicleDocumentKind = (typeof VEHICLE_DOCUMENT_KINDS)[number];

/** Each paper's name in the reader's language. */
export const VEHICLE_KIND_KEYS: Record<VehicleDocumentKind, TranslationKey> = {
  rovinieta: 'vehicles.kind.rovinieta',
  rca: 'vehicles.kind.rca',
  itp: 'vehicles.kind.itp',
  casco: 'vehicles.kind.casco',
  trusa: 'vehicles.kind.trusa',
  extinctor: 'vehicles.kind.extinctor',
};

/** The refusals the integration names by a code in its message (vehicles.py, ERROR_CODES). */
export const VEHICLES_ERROR_CODES = ['invalid', 'already_configured', 'not_found', 'too_many'] as const;
export type VehiclesErrorCode = (typeof VEHICLES_ERROR_CODES)[number];

// The same limits as the integration and the parent.
const VEHICLE_ID = /^[a-f0-9]{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
export const VEHICLE_NAME_MAX = 40;
export const VEHICLE_NOTE_MAX = 120;

function hasOnlyKeys(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

const shortText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max && !CONTROL_CHARACTERS.test(value);

function isValidDocuments(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(
    ([kind, item]) =>
      (VEHICLE_DOCUMENT_KINDS as readonly string[]).includes(kind) &&
      isRecord(item) &&
      hasOnlyKeys(item, ['expires'], ['note']) &&
      (item.expires === null || (typeof item.expires === 'string' && DATE.test(item.expires))) &&
      (item.note === undefined || shortText(item.note, VEHICLE_NOTE_MAX)),
  );
}

export function isVehiclesMessageType(type: unknown): type is VehiclesMessageType {
  return typeof type === 'string' && (VEHICLES_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly the documented shape of each command, nothing more. */
export function isValidVehiclesMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case VEHICLES_LIST_TYPE:
      return hasOnlyKeys(message, ['type']);
    case VEHICLES_SAVE_TYPE:
      return (
        hasOnlyKeys(message, ['type', 'name', 'plate', 'vin', 'reminders', 'documents'], ['vehicle_id']) &&
        (message.vehicle_id === undefined || (typeof message.vehicle_id === 'string' && VEHICLE_ID.test(message.vehicle_id))) &&
        shortText(message.name, VEHICLE_NAME_MAX) &&
        typeof message.plate === 'string' &&
        message.plate.trim().length >= 2 &&
        shortText(message.plate, 16) &&
        shortText(message.vin, 17) &&
        typeof message.reminders === 'boolean' &&
        isValidDocuments(message.documents)
      );
    case VEHICLES_REMOVE_TYPE:
      return hasOnlyKeys(message, ['type', 'vehicle_id']) && typeof message.vehicle_id === 'string' && VEHICLE_ID.test(message.vehicle_id);
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

export type VehicleDocument = {
  expires: string;
  note: string;
  daysLeft: number | null;
  entityId: string | null;
};

export type Vehicle = {
  vehicleId: string;
  name: string;
  plate: string;
  vin: string;
  reminders: boolean;
  documents: Partial<Record<VehicleDocumentKind, VehicleDocument>>;
};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export function parseVehicles(value: unknown): Vehicle[] | null {
  if (!isRecord(value) || !Array.isArray(value.vehicles)) return null;
  const vehicles: Vehicle[] = [];
  for (const row of value.vehicles) {
    if (!isRecord(row) || typeof row.vehicle_id !== 'string' || !VEHICLE_ID.test(row.vehicle_id)) continue;
    const documents: Vehicle['documents'] = {};
    const raw = isRecord(row.documents) ? row.documents : {};
    for (const kind of VEHICLE_DOCUMENT_KINDS) {
      const item = raw[kind];
      if (!isRecord(item) || typeof item.expires !== 'string' || !DATE.test(item.expires)) continue;
      documents[kind] = {
        expires: item.expires,
        note: str(item.note),
        daysLeft: typeof item.days_left === 'number' && Number.isFinite(item.days_left) ? item.days_left : null,
        entityId: typeof item.entity_id === 'string' && item.entity_id ? item.entity_id : null,
      };
    }
    vehicles.push({
      vehicleId: row.vehicle_id,
      name: str(row.name),
      plate: str(row.plate),
      vin: str(row.vin),
      reminders: row.reminders !== false,
      documents,
    });
  }
  return vehicles;
}

export function parseSavedVehicleId(value: unknown): string | null {
  return isRecord(value) && typeof value.vehicle_id === 'string' && VEHICLE_ID.test(value.vehicle_id) ? value.vehicle_id : null;
}

/** The code a refusal names, read from its message (the panel bridge keeps only the message). */
export function vehiclesErrorCode(error: unknown): VehiclesErrorCode | null {
  const message =
    error instanceof Error ? error.message : isRecord(error) && typeof error.message === 'string' ? error.message : '';
  const code = message.trim();
  return (VEHICLES_ERROR_CODES as readonly string[]).includes(code) ? (code as VehiclesErrorCode) : null;
}

/** A Romanian plate with its spaces, B 123 ABC; anything else as written. */
export function prettyPlate(plate: string): string {
  const match = /^([A-Z]{1,2})(\d{2,3})([A-Z]{3})$/.exec(plate);
  return match ? `${match[1]} ${match[2]} ${match[3]}` : plate;
}

export type VehicleTone = 'ok' | 'warn' | 'danger';

/** Past or within a week: danger; within a month: warn. */
export function vehicleDocumentTone(daysLeft: number | null): VehicleTone {
  if (daysLeft === null) return 'ok';
  if (daysLeft <= 7) return 'danger';
  return daysLeft <= 30 ? 'warn' : 'ok';
}

/** The paper of all the cars that comes first, for the row in Accounts and services. */
export function nextVehicleDocument(
  vehicles: Vehicle[],
): { vehicle: Vehicle; kind: VehicleDocumentKind; document: VehicleDocument } | null {
  let next: { vehicle: Vehicle; kind: VehicleDocumentKind; document: VehicleDocument } | null = null;
  for (const vehicle of vehicles) {
    for (const kind of VEHICLE_DOCUMENT_KINDS) {
      const document = vehicle.documents[kind];
      if (!document) continue;
      if (!next || document.expires < next.document.expires) next = { vehicle, kind, document };
    }
  }
  return next;
}

/** Where each paper is checked officially (all of them ask for a captcha). */
export const VEHICLE_CHECK_LINKS: Partial<Record<VehicleDocumentKind, string>> = {
  rovinieta: 'https://portal.etoll.ro/web/guest/verificare-rovinieta',
  rca: 'https://www.aida.info.ro/polite-rca',
  itp: 'https://itp.ro/itp',
};
