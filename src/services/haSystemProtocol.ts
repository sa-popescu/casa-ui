import { isRecord } from '../utils/values';

/**
 * Energy, network, voice and the developer tools, from Casa UI's Settings
 * (custom_components/casaui/ha_system.py). Administrators only. Part of
 * HA_ADMIN_MESSAGE_TYPES, so the panel bridge passes them only in exactly
 * these shapes (isValidHaSystemMessage here, the same checks in the parent's
 * isValidHaAdminMessage).
 */

export const HA_ENERGY_TYPE = 'casaui/ha/energy';
export const HA_ENERGY_DEVICE_TYPE = 'casaui/ha/energy_device';
export const HA_NETWORK_TYPE = 'casaui/ha/network';
export const HA_NETWORK_URLS_TYPE = 'casaui/ha/network_urls';
export const HA_NETWORK_ADAPTERS_TYPE = 'casaui/ha/network_adapters';
export const HA_VOICE_TYPE = 'casaui/ha/voice';
export const HA_VOICE_PREFERRED_TYPE = 'casaui/ha/voice_preferred';
export const HA_VOICE_EXPOSE_TYPE = 'casaui/ha/voice_expose';
export const HA_TEMPLATE_TYPE = 'casaui/ha/template';
export const HA_ACTION_TYPE = 'casaui/ha/action';
export const HA_SERVER_TYPE = 'casaui/ha/server';

export const HA_SYSTEM_MESSAGE_TYPES = [
  HA_ENERGY_TYPE,
  HA_ENERGY_DEVICE_TYPE,
  HA_NETWORK_TYPE,
  HA_NETWORK_URLS_TYPE,
  HA_NETWORK_ADAPTERS_TYPE,
  HA_VOICE_TYPE,
  HA_VOICE_PREFERRED_TYPE,
  HA_VOICE_EXPOSE_TYPE,
  HA_TEMPLATE_TYPE,
  HA_ACTION_TYPE,
  HA_SERVER_TYPE,
] as const;

export const HA_SERVER_ACTIONS = ['check_config', 'reload_all', 'restart'] as const;
export type HaServerAction = (typeof HA_SERVER_ACTIONS)[number];

// The same patterns as the integration and the parent.
const ENTITY_ID = /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,255}$/;
const STATISTIC_ID = /^[a-z0-9_]{1,64}[.:][a-z0-9_]{1,255}$/;
const DOMAIN_NAME = /^[a-z0-9_]{1,64}$/;
const ADAPTER_NAME = /^[A-Za-z0-9_.:@-]{1,64}$/;
const PIPELINE_ID = /^[A-Za-z0-9_.-]{1,128}$/;
/** An address Home Assistant is reached at: http(s), a host and maybe a port, nothing more. */
export const HA_URL = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/?$|^https?:\/\/\[[0-9A-Fa-f:.]+\](?::\d{1,5})?\/?$/;
export const HA_TEMPLATE_MAX = 20_000;
export const HA_ACTION_DATA_MAX = 32_000;

function within(message: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  return (
    Object.keys(message).every((key) => required.includes(key) || optional.includes(key)) &&
    required.every((key) => key in message)
  );
}

const urlOk = (value: unknown) => typeof value === 'string' && (value === '' || (value.length <= 255 && HA_URL.test(value)));

function jsonSize(value: unknown): number | null {
  try {
    return JSON.stringify(value).length;
  } catch {
    return null;
  }
}

/** Exactly the documented shape of each command; false for any other type. */
export function isValidHaSystemMessage(message: Record<string, unknown>): boolean {
  switch (message.type) {
    case HA_ENERGY_TYPE:
    case HA_NETWORK_TYPE:
    case HA_VOICE_TYPE:
      return within(message, ['type']);
    case HA_ENERGY_DEVICE_TYPE:
      return (
        within(message, ['type', 'statistic_id', 'add'], ['name']) &&
        typeof message.statistic_id === 'string' &&
        STATISTIC_ID.test(message.statistic_id) &&
        typeof message.add === 'boolean' &&
        (!('name' in message) || (typeof message.name === 'string' && message.name.length <= 100))
      );
    case HA_NETWORK_URLS_TYPE:
      return (
        within(message, ['type'], ['internal_url', 'external_url']) &&
        ('internal_url' in message || 'external_url' in message) &&
        (!('internal_url' in message) || urlOk(message.internal_url)) &&
        (!('external_url' in message) || urlOk(message.external_url))
      );
    case HA_NETWORK_ADAPTERS_TYPE:
      return (
        within(message, ['type', 'adapters']) &&
        Array.isArray(message.adapters) &&
        message.adapters.length <= 32 &&
        message.adapters.every((name) => typeof name === 'string' && ADAPTER_NAME.test(name))
      );
    case HA_VOICE_PREFERRED_TYPE:
      return within(message, ['type', 'pipeline_id']) && typeof message.pipeline_id === 'string' && PIPELINE_ID.test(message.pipeline_id);
    case HA_VOICE_EXPOSE_TYPE:
      return (
        within(message, ['type', 'entity_ids', 'expose']) &&
        Array.isArray(message.entity_ids) &&
        message.entity_ids.length >= 1 &&
        message.entity_ids.length <= 500 &&
        message.entity_ids.every((id) => typeof id === 'string' && ENTITY_ID.test(id)) &&
        typeof message.expose === 'boolean'
      );
    case HA_TEMPLATE_TYPE:
      return within(message, ['type', 'template']) && typeof message.template === 'string' && message.template.length >= 1 && message.template.length <= HA_TEMPLATE_MAX;
    case HA_ACTION_TYPE: {
      if (!within(message, ['type', 'domain', 'service'], ['data'])) return false;
      if (typeof message.domain !== 'string' || !DOMAIN_NAME.test(message.domain)) return false;
      if (typeof message.service !== 'string' || !DOMAIN_NAME.test(message.service)) return false;
      if (!('data' in message)) return true;
      const size = isRecord(message.data) && !Array.isArray(message.data) ? jsonSize(message.data) : null;
      return size !== null && size <= HA_ACTION_DATA_MAX;
    }
    case HA_SERVER_TYPE:
      return within(message, ['type', 'action']) && (HA_SERVER_ACTIONS as readonly unknown[]).includes(message.action);
    default:
      return false;
  }
}

// ── The answers, trusting nothing ────────────────────────────────────────────

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

export type HaEnergySource = { type: string; name: string | null; stats: Array<{ role: string; statisticId: string; name: string }> };
export type HaEnergyDevice = { statisticId: string; name: string };
export type HaEnergy = { available: boolean; sources: HaEnergySource[]; devices: HaEnergyDevice[]; candidates: HaEnergyDevice[] };

function parseDevices(value: unknown): HaEnergyDevice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!isRecord(row)) return [];
    const statisticId = str(row.statistic_id);
    return statisticId ? [{ statisticId, name: str(row.name) || statisticId }] : [];
  });
}

export function parseHaEnergy(value: unknown): HaEnergy | null {
  if (!isRecord(value)) return null;
  const sources = Array.isArray(value.sources)
    ? value.sources.flatMap((source) => {
        if (!isRecord(source)) return [];
        const stats = Array.isArray(source.stats)
          ? source.stats.flatMap((stat) => {
              if (!isRecord(stat)) return [];
              const statisticId = str(stat.statistic_id);
              return statisticId ? [{ role: str(stat.role) ?? '', statisticId, name: str(stat.name) || statisticId }] : [];
            })
          : [];
        return [{ type: str(source.type) ?? '', name: str(source.name), stats }];
      })
    : [];
  return { available: value.available === true, sources, devices: parseDevices(value.devices), candidates: parseDevices(value.candidates) };
}

export type HaNetworkAdapter = { name: string; enabled: boolean; isDefault: boolean; ipv4: string[]; ipv6: string[] };
export type HaNetwork = { available: boolean; internalUrl: string; externalUrl: string; adapters: HaNetworkAdapter[]; configured: string[] };

export function parseHaNetwork(value: unknown): HaNetwork | null {
  if (!isRecord(value)) return null;
  const adapters = Array.isArray(value.adapters)
    ? value.adapters.flatMap((adapter) => {
        if (!isRecord(adapter)) return [];
        const name = str(adapter.name);
        return name ? [{ name, enabled: adapter.enabled === true, isDefault: adapter.default === true, ipv4: strings(adapter.ipv4), ipv6: strings(adapter.ipv6) }] : [];
      })
    : [];
  return {
    available: value.available === true,
    internalUrl: str(value.internal_url) ?? '',
    externalUrl: str(value.external_url) ?? '',
    adapters,
    configured: strings(value.configured_adapters),
  };
}

export type HaPipeline = { id: string; name: string; language: string; conversationEngine: string; sttEngine: string | null; ttsEngine: string | null; wakeWord: string | null };
export type HaVoiceEntity = { entityId: string; name: string; exposed: boolean };
export type HaVoice = { available: boolean; pipelines: HaPipeline[]; preferred: string | null; entities: HaVoiceEntity[] };

export function parseHaVoice(value: unknown): HaVoice | null {
  if (!isRecord(value)) return null;
  const pipelines = Array.isArray(value.pipelines)
    ? value.pipelines.flatMap((pipeline) => {
        if (!isRecord(pipeline)) return [];
        const id = str(pipeline.id);
        if (!id) return [];
        return [
          {
            id,
            name: str(pipeline.name) || id,
            language: str(pipeline.language) ?? '',
            conversationEngine: str(pipeline.conversation_engine) ?? '',
            sttEngine: str(pipeline.stt_engine),
            ttsEngine: str(pipeline.tts_engine),
            wakeWord: str(pipeline.wake_word_entity),
          },
        ];
      })
    : [];
  const entities = Array.isArray(value.entities)
    ? value.entities.flatMap((entity) => {
        if (!isRecord(entity)) return [];
        const entityId = str(entity.entity_id);
        return entityId && ENTITY_ID.test(entityId) ? [{ entityId, name: str(entity.name) || entityId, exposed: entity.exposed === true }] : [];
      })
    : [];
  return { available: value.available === true, pipelines, preferred: str(value.preferred), entities };
}

export type HaConfigCheck = { valid: boolean; errors: string[]; warnings: string[] };

export function parseHaConfigCheck(value: unknown): HaConfigCheck | null {
  if (!isRecord(value)) return null;
  const errors = strings(value.errors);
  return { valid: value.valid === true || (value.ok === true && errors.length === 0), errors, warnings: strings(value.warnings) };
}
