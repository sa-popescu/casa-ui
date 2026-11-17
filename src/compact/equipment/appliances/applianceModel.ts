import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { resolveActions, type ResolvedAction } from '../actions/actionModel';
import { resolveConsumables, type ResolvedConsumable } from '../consumables/consumableModel';
import { BUILT_IN_PROFILES } from '../profiles/builtIn';
import { compileProfile, resolveSlots, type CompiledProfile, type DeviceFacts } from '../profiles/compileProfile';
import { applyDeviceEdits, type DeviceEdits } from '../profiles/deviceEdits';
import { BLOCK_CATALOGUE, isBlockType } from '../profiles/profileCatalogue';
import type { StatusLine } from '../profiles/profileTypes';
import { DEFAULT_APPLIANCE_RULES, recognizeDevice, type ApplianceRules } from '../profiles/recognizeDevice';
import { statusLineOf } from '../status/builtInLines';

/**
 * The appliances of the house, read from Home Assistant's registries: the
 * air conditioner, the TV, the litter box and the like. Which device is which
 * kind, and which of its entities plays which part, is the profiles' business
 * (src/compact/equipment/profiles); this file turns the registries into what
 * they read and puts the result in order.
 *
 * Every entity of an appliance is kept (its controls, its settings, its
 * readings), so its page can offer everything Home Assistant knows about it,
 * the parts its blocks draw and the rest in plain rows.
 */

export type ApplianceEntity = {
  entityId: string;
  domain: string;
  // As the page shows it: the name given in Home Assistant, else the
  // entity's own name without the device's in front.
  label: string;
  // The integration's own name for it, for recognising what it is.
  originalName: string;
  category: 'config' | 'diagnostic' | null;
  deviceClass?: string;
  hidden: boolean;
  // The integration behind it (a TV's remote takes that integration's key names).
  platform?: string;
  // The label and group before the household's changes to this device's
  // page (profiles/deviceEdits.ts), and whether it was left off the page.
  defaultLabel: string;
  defaultCategory: 'config' | 'diagnostic' | null;
  pageHidden: boolean;
};

export type Appliance = {
  id: string;
  name: string;
  areaId: string | null;
  manufacturer?: string;
  model?: string;
  platform?: string;
  // What kind of appliance it is, and so how its card and page look.
  profile: CompiledProfile;
  // What the page and the card are about: the climate entity, the TV's player…
  primaryEntityId: string | null;
  // The entities of each part the profile names, in entity id order.
  slots: Record<string, ApplianceEntity[]>;
  entities: ApplianceEntity[];
  // The entities the household put on top of this device's page, in order.
  pinned: ApplianceEntity[];
  // The buttons of its page: its kind's and its own (actions/actionModel.ts).
  actions: ResolvedAction[];
  // The line under its name: its own, else its kind's (status/statusLineModel.ts).
  statusLine: StatusLine;
  // What it has to replace or refill: its kind's and its own (consumables/consumableModel.ts).
  consumables: ResolvedConsumable[];
};

type DiscoverInput = {
  entities: readonly HaEntityRegistryEntry[];
  devices: readonly HaDeviceRegistryEntry[];
  states: HaEntityStateMap;
  // The profiles in use, compiled; the built-in ones when left out.
  profiles?: readonly CompiledProfile[];
  rules?: ApplianceRules;
  // By device id, the profile the household says a device is.
  deviceProfiles?: Readonly<Record<string, string>>;
  // By device id, the household's changes to that device (its kind, its page).
  deviceEdits?: Readonly<Record<string, DeviceEdits>>;
};

let builtInCompiled: CompiledProfile[] | null = null;
function builtInProfiles() {
  builtInCompiled ??= BUILT_IN_PROFILES.map(compileProfile);
  return builtInCompiled;
}

function domainOf(entityId: string) {
  return entityId.split('.', 1)[0] ?? '';
}

function stripDeviceName(label: string, deviceName: string) {
  const trimmed = label.trim();
  if (!deviceName) return trimmed;
  const lowerLabel = trimmed.toLowerCase();
  const lowerDevice = deviceName.trim().toLowerCase();
  if (lowerLabel.startsWith(`${lowerDevice} `)) return trimmed.slice(deviceName.trim().length + 1).trim();
  return trimmed;
}

function humanizeObjectId(entityId: string) {
  const objectId = entityId.split('.')[1] ?? entityId;
  const words = objectId.replace(/_+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : entityId;
}

function entityLabel(entry: HaEntityRegistryEntry, states: HaEntityStateMap, deviceName: string) {
  if (entry.name?.trim()) return entry.name.trim();
  const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
  if (typeof friendly === 'string' && friendly.trim()) {
    const stripped = stripDeviceName(friendly, deviceName);
    if (stripped) return stripped;
  }
  if (entry.originalName?.trim()) return entry.originalName.trim();
  return humanizeObjectId(entry.entityId);
}

function toCategory(value: string | undefined): ApplianceEntity['category'] {
  return value === 'config' || value === 'diagnostic' ? value : null;
}

function deviceDisplayName(device: HaDeviceRegistryEntry) {
  return (device.nameByUser ?? device.name ?? '').trim();
}

function deviceText(device: HaDeviceRegistryEntry) {
  return [device.name, device.nameByUser, device.model, device.manufacturer].map((part) => part ?? '').join(' ');
}

type Draft = Omit<Appliance, 'slots' | 'primaryEntityId' | 'pinned' | 'actions' | 'statusLine' | 'consumables'>;

/** A device that may be an appliance, as the profiles read it. */
export type CandidateDevice = {
  id: string;
  name: string;
  areaId: string | null;
  manufacturer?: string;
  model?: string;
  platform?: string;
  entities: ApplianceEntity[];
  facts: DeviceFacts;
};

/**
 * The devices the profiles are asked about: every real, enabled device with
 * live entities that is not of a skipped integration.
 */
export function candidateDevices({ entities, devices, states, rules }: Pick<DiscoverInput, 'entities' | 'devices' | 'states' | 'rules'>): CandidateDevice[] {
  const skipped = new Set((rules ?? DEFAULT_APPLIANCE_RULES).skippedPlatforms);
  const byDevice = new Map<string, HaEntityRegistryEntry[]>();
  entities.forEach((entry) => {
    if (!entry.deviceId || entry.disabledBy) return;
    const list = byDevice.get(entry.deviceId) ?? [];
    list.push(entry);
    byDevice.set(entry.deviceId, list);
  });
  const candidates: CandidateDevice[] = [];
  devices.forEach((device) => {
    if (device.entryType === 'service' || device.disabledBy) return;
    const entries = (byDevice.get(device.id) ?? []).filter((entry) => states[entry.entityId] !== undefined);
    if (entries.length === 0) return;
    const platform = entries.map((entry) => entry.platform).find(Boolean);
    if (entries.every((entry) => skipped.has(entry.platform ?? ''))) return;
    const name = deviceDisplayName(device);
    const applianceEntities: ApplianceEntity[] = entries
      .map((entry) => {
        const label = entityLabel(entry, states, name);
        const category = toCategory(entry.entityCategory);
        return {
          entityId: entry.entityId,
          domain: domainOf(entry.entityId),
          label,
          originalName: entry.originalName ?? '',
          category,
          deviceClass: entry.deviceClass,
          hidden: Boolean(entry.hiddenBy),
          platform: entry.platform,
          defaultLabel: label,
          defaultCategory: category,
          pageHidden: false,
        };
      })
      .sort((left, right) => left.entityId.localeCompare(right.entityId));
    candidates.push({
      id: device.id,
      name: name || humanizeObjectId(applianceEntities[0]!.entityId),
      areaId: device.areaId ?? entries.find((entry) => entry.areaId)?.areaId ?? null,
      manufacturer: device.manufacturer,
      model: device.model,
      platform,
      entities: applianceEntities,
      facts: { text: deviceText(device), platform, entities: applianceEntities, states },
    });
  });
  return candidates;
}

/**
 * A TV usually reaches Home Assistant through several integrations, and a
 * universal media player put over them is what the household uses, while
 * the parts are hidden. That player has no device of its own: when exactly
 * one TV's own player is hidden and exactly one such universal TV player
 * exists, it stands in for the TV's.
 */
function adoptUniversalPlayer(drafts: Draft[], entities: readonly HaEntityRegistryEntry[], states: HaEntityStateMap) {
  const registryById = new Map(entities.map((entry) => [entry.entityId, entry] as const));
  const withHiddenPlayer = drafts.filter((draft) => {
    if (!draft.profile.universalPlayer) return false;
    const players = draft.entities.filter((entity) => entity.domain === 'media_player');
    return players.length > 0 && players.every((entity) => entity.hidden);
  });
  if (withHiddenPlayer.length !== 1) return;
  const loosePlayers = Object.entries(states).filter(([entityId, state]) => {
    if (domainOf(entityId) !== 'media_player') return false;
    const entry = registryById.get(entityId);
    if (entry && (entry.deviceId || entry.hiddenBy || entry.disabledBy)) return false;
    return state.rawAttributes?.device_class === 'tv' || state.mediaDeviceClass === 'tv';
  });
  if (loosePlayers.length !== 1) return;
  const [entityId, state] = loosePlayers[0]!;
  const tv = withHiddenPlayer[0]!;
  const friendly = state.rawAttributes?.friendly_name;
  const label = typeof friendly === 'string' && friendly.trim() ? friendly.trim() : humanizeObjectId(entityId);
  tv.entities = [
    {
      entityId,
      domain: 'media_player',
      label,
      originalName: '',
      category: null,
      deviceClass: 'tv',
      hidden: false,
      defaultLabel: label,
      defaultCategory: null,
      pageHidden: false,
    },
    ...tv.entities,
  ];
}

/** The appliances of the house, in a steady order: by profile, then by name. */
export function discoverAppliances({ entities, devices, states, profiles, rules, deviceProfiles, deviceEdits }: DiscoverInput): Appliance[] {
  const usedProfiles = profiles ?? builtInProfiles();
  const usedRules = rules ?? DEFAULT_APPLIANCE_RULES;
  const drafts: Draft[] = [];
  candidateDevices({ entities, devices, states, rules: usedRules }).forEach(({ facts, ...device }) => {
    // What the household says a device is wins over what it looks like.
    const forcedId = deviceProfiles?.[device.id] ?? deviceEdits?.[device.id]?.profile;
    const forced = forcedId && device.entities.some((entity) => !entity.hidden) ? usedProfiles.find((profile) => profile.id === forcedId) : undefined;
    const profile = forced ?? recognizeDevice(facts, usedProfiles, usedRules);
    if (profile) drafts.push({ ...device, profile });
  });

  adoptUniversalPlayer(drafts, entities, states);
  const appliances = drafts.map((draft): Appliance => {
    // The parts are found on the entities as Home Assistant has them; the
    // household's names, groups and omissions are laid over what was found.
    const found = resolveSlots(draft.profile, draft.entities, states);
    const edits = deviceEdits?.[draft.id];
    const { entities: shown, pinned } = applyDeviceEdits(draft.entities, edits);
    const byId = new Map(shown.map((entity) => [entity.entityId, entity] as const));
    const slots = Object.fromEntries(
      Object.entries(found).map(([name, list]) => {
        const mapped = list.flatMap((entity) => byId.get(entity.entityId) ?? []);
        // A part that takes several entities loses the ones left off the page;
        // a part that is one entity (the main control) keeps it.
        return [name, draft.profile.compiledSlots[name]?.pick === 'all' ? mapped.filter((entity) => !entity.pageHidden) : mapped];
      }),
    );
    const actions = resolveActions({
      kindActions: draft.profile.actions,
      slots,
      deviceEntityIds: new Set(draft.entities.map((entity) => entity.entityId)),
      hiddenActions: edits?.hiddenActions,
      deviceActions: edits?.actions,
    });
    const statusLine = edits?.status ?? statusLineOf(draft.profile.status);
    const consumables = resolveConsumables({
      kindConsumables: draft.profile.consumables,
      slots,
      deviceEntityIds: new Set(draft.entities.map((entity) => entity.entityId)),
      hidden: edits?.hiddenConsumables,
      deviceConsumables: edits?.consumables,
    });
    return { ...draft, entities: shown, pinned, slots, actions, statusLine, consumables, primaryEntityId: slots.primary?.[0]?.entityId ?? null };
  });
  return appliances.sort((left, right) => left.profile.order - right.profile.order || left.name.localeCompare(right.name));
}

// ── Reading an appliance ───────────────────────────────────────────────────

/** The first entity of a slot. */
export function slotEntity(appliance: Appliance, slot: string): ApplianceEntity | undefined {
  return appliance.slots[slot]?.[0];
}

/** Every entity of a slot. */
export function slotEntities(appliance: Appliance, slot: string): ApplianceEntity[] {
  return appliance.slots[slot] ?? [];
}

/** The entities the page's blocks draw, so the plain rows under them leave them out. */
export function claimedEntityIds(appliance: Appliance): Set<string> {
  const ids = new Set<string>();
  appliance.profile.blocks.forEach((block) => {
    if (!isBlockType(block.type)) return;
    BLOCK_CATALOGUE[block.type].claims.forEach((slot) => slotEntities(appliance, slot).forEach((entity) => ids.add(entity.entityId)));
  });
  return ids;
}

// A card never offers these with one tap, whatever a profile says.
const GUARDED_DOMAINS = new Set(['lock', 'alarm_control_panel', 'cover']);

/** The one action the appliance's card offers, on which entity; null when it has none. */
export function quickActionOf(appliance: Appliance) {
  const action = appliance.profile.quick;
  const target = action ? slotEntity(appliance, action.slot) : undefined;
  if (!action || !target || GUARDED_DOMAINS.has(target.domain)) return null;
  return { action, target, data: { ...action.data, entity_id: target.entityId } };
}

/** Whether a block has anything to draw for this appliance. */
export function blockHasContent(appliance: Appliance, blockType: string) {
  if (!isBlockType(blockType)) return false;
  // The actions draw no part of the appliance: they need an action.
  if (blockType === 'actions') return appliance.actions.length > 0;
  if (blockType === 'consumables') return appliance.consumables.length > 0;
  return BLOCK_CATALOGUE[blockType].needsAny.some((slot) => slotEntities(appliance, slot).length > 0);
}

export function isUnavailable(state: string | undefined) {
  return state === undefined || state === 'unavailable';
}

/** Whether the appliance is running now, for the "On" filter. */
export function isApplianceActive(appliance: Appliance, states: HaEntityStateMap): boolean {
  const rule = appliance.profile.active;
  if (!rule) return false;
  return slotEntities(appliance, rule.slot).some((entity) => {
    const state = states[entity.entityId]?.state;
    if (state === undefined) return false;
    return rule.is ? rule.is.includes(state) : !(rule.isNot ?? []).includes(state);
  });
}

// Sensors that need someone whatever the appliance.
const PROBLEM_CLASSES = new Set(['problem', 'safety', 'moisture', 'smoke', 'gas']);

/**
 * What needs someone: a problem the appliance reports, a door left open (on
 * a fridge), an appliance Home Assistant cannot reach. Entity ids, the
 * unreachable appliance first.
 */
export function applianceAttention(appliance: Appliance, states: HaEntityStateMap): string[] {
  const problems = appliance.entities.filter((entity) => {
    if (entity.domain !== 'binary_sensor') return false;
    if (states[entity.entityId]?.state !== 'on') return false;
    const deviceClass = entity.deviceClass ?? states[entity.entityId]?.rawAttributes?.device_class;
    if (typeof deviceClass === 'string' && PROBLEM_CLASSES.has(deviceClass)) return true;
    return appliance.profile.attentionTests.some((test) => test(entity, states));
  });
  const ids = problems.map((entity) => entity.entityId);
  const primary = appliance.primaryEntityId;
  if (primary && isUnavailable(states[primary]?.state)) ids.unshift(primary);
  return ids;
}
