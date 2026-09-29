import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';

/*
 * Picks the Home Assistant entities that describe the host itself for the
 * System status page.
 *
 * A real install carries many look-alikes: every add-on publishes its own
 * "CPU percent" and "Memory percent", a speed test reports a ping of 1 800 000
 * ms when it failed, the router exposes the public address under an "IP" name,
 * and the backup integration has an enum "manager state" next to the real
 * timestamp. Taking the first entity whose name contains "memory" or "ip" is
 * what put an add-on's 6% RAM and the router's public address on the page, so
 * every kind is classified strictly and the candidates are ranked instead.
 *
 * Entity names come from Home Assistant in the owner's language, which is why
 * the word lists below carry English, Italian, French and Romanian wordings.
 * They live in regular expressions and word checks rather than string
 * literals on purpose: they are matched against data, never shown.
 */

export type SystemSensorKind =
  // Host telemetry
  | 'processorUse'
  | 'processorTemperature'
  | 'memoryUsage'
  | 'memoryUse'
  | 'memoryFree'
  | 'diskUsage'
  | 'diskUse'
  | 'diskFree'
  | 'diskTotal'
  | 'swapUsage'
  | 'swapUse'
  | 'load1m'
  | 'load5m'
  | 'load15m'
  | 'uptime'
  | 'networkIn'
  | 'networkOut'
  // Connectivity
  | 'ipAddress'
  | 'publicIp'
  | 'latency'
  | 'internetConnection'
  | 'wanStatus'
  | 'speedDownload'
  | 'speedUpload'
  | 'speedPing'
  // Backups
  | 'backupTimestamp'
  | 'backupNext'
  | 'backupSize'
  | 'backupsStale'
  // Hardware and services
  | 'powerSupply'
  | 'zigbeeCoordinator'
  | 'zigbeeLastReset'
  | 'coreCpu'
  | 'coreMemory'
  | 'osVersion';

export type SystemSensorMatch = {
  entityId: string;
  entity: MockEntityState;
  kind: SystemSensorKind;
  /** Integration that owns the entity, when the entity registry says so. */
  platform?: string;
  /** Higher wins when several entities claim the same kind. */
  score: number;
};

/** Kinds that describe the machine, where System Monitor is the reference source. */
const HOST_KINDS: ReadonlySet<SystemSensorKind> = new Set<SystemSensorKind>([
  'processorUse',
  'processorTemperature',
  'memoryUsage',
  'memoryUse',
  'memoryFree',
  'diskUsage',
  'diskUse',
  'diskFree',
  'diskTotal',
  'swapUsage',
  'swapUse',
  'load1m',
  'load5m',
  'load15m',
  'uptime',
  'networkIn',
  'networkOut',
]);

/**
 * Kinds the "Refresh sensors" button may poll with `homeassistant.update_entity`.
 * A speed test is left out because polling it runs a full test and burns
 * bandwidth; backups, Zigbee and the Supervisor stats refresh on their own.
 */
export const REFRESHABLE_SYSTEM_KINDS: ReadonlySet<SystemSensorKind> = new Set<SystemSensorKind>([
  ...HOST_KINDS,
  'ipAddress',
  'latency',
]);

/**
 * Anything slower than a minute is not a round trip but a failure sentinel:
 * speedtest.net reports 1 800 000 ms when its ping did not complete.
 */
export const MAX_PLAUSIBLE_LATENCY_MS = 60_000;

const UNAVAILABLE_STATES = new Set(['', 'unknown', 'unavailable', 'none', 'null']);
const DATA_SIZE_UNITS = new Set(['b', 'kb', 'kib', 'mb', 'mib', 'gb', 'gib', 'tb', 'tib']);
const TEMPERATURE_UNITS = new Set(['°c', '°f', 'k', 'c', 'f', '℃', '℉']);

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Lowercase, accent-free words separated by single spaces, so "Descărcare",
 * "Load (1m)" and "load_1m" all compare the same way.
 */
export function normalizeSensorText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

export function entityUnit(entity: MockEntityState): string {
  return text(entity.unit) || text(entity.rawAttributes?.unit_of_measurement);
}

function entityDeviceClass(entity: MockEntityState): string {
  return text(entity.rawAttributes?.device_class).toLowerCase();
}

export function isUsableState(entity: MockEntityState): boolean {
  return !UNAVAILABLE_STATES.has(text(entity.state).toLowerCase());
}

export function parseNumericState(entity: MockEntityState): number | null {
  if (typeof entity.numericValue === 'number' && Number.isFinite(entity.numericValue)) {
    return entity.numericValue;
  }
  const raw = text(entity.state);
  if (!raw) {
    return null;
  }
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Word matcher over the id and the friendly name, whole words only. */
type Words = {
  has: (...phrases: string[]) => boolean;
  contains: (...fragments: string[]) => boolean;
};

function buildWords(objectId: string, friendlyName: string): Words {
  const padded = ` ${normalizeSensorText(objectId)} ${normalizeSensorText(friendlyName)} `;
  return {
    has: (...phrases) => phrases.some((phrase) => padded.includes(` ${phrase} `)),
    contains: (...fragments) => fragments.some((fragment) => padded.includes(fragment)),
  };
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function looksLikeIpAddress(value: string): boolean {
  if (IPV4_PATTERN.test(value)) {
    return true;
  }
  // IPv6: hex groups and colons only, at least two colons.
  return /^[0-9a-f:]+$/i.test(value) && (value.match(/:/g) ?? []).length >= 2;
}

/** RFC 1918, loopback, link-local and carrier-grade NAT ranges. */
export function isPrivateIpv4(value: string): boolean {
  const match = IPV4_PATTERN.exec(value.trim());
  if (!match) {
    return false;
  }
  const [a, b] = [Number(match[1]), Number(match[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function looksLikeTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value.replace(' ', 'T')));
}

/*
 * Supervisor statistics. The hassio integration names them after the add-on,
 * so the suffix is what identifies them, and it is translated with the rest of
 * the entity name: `_cpu_percent` in English, `_procentul_cpu` in Romanian.
 */
const HASSIO_CPU_STAT = /_(cpu_percent|procentul_cpu|procent_cpu|percentuale_(di_)?cpu|pourcentage_(du_)?cpu|cpu_prozent)$/;
const HASSIO_MEMORY_STAT =
  /_(memory_percent|procent_de_memorie|procentul_memoriei|procent_memorie|percentuale_(di_)?memoria|pourcentage_(de_(la_)?)?memoire|speicher_prozent)$/;

function classifyHassioStat(objectId: string): SystemSensorKind | 'excluded' | null {
  const isCpu = HASSIO_CPU_STAT.test(objectId);
  const isMemory = !isCpu && HASSIO_MEMORY_STAT.test(objectId);
  if (!isCpu && !isMemory) {
    return null;
  }
  if (objectId.startsWith('home_assistant_core_')) {
    return isCpu ? 'coreCpu' : 'coreMemory';
  }
  // An add-on or the Supervisor: real numbers, but never the host's.
  return 'excluded';
}

function isDownloadWord(words: Words) {
  return words.has('download', 'descarcare', 'scaricamento', 'telechargement', 'descarga');
}

function isUploadWord(words: Words) {
  return words.has('upload', 'incarcare', 'caricamento', 'envoi', 'televersement', 'carga');
}

function isFreeWord(words: Words) {
  return words.has('free', 'available', 'liber', 'libera', 'libero', 'libre', 'disponibil', 'disponibile', 'disponible');
}

function isCpuWord(words: Words) {
  return words.has('cpu', 'processor', 'processore', 'procesor', 'procesorului', 'processeur');
}

function classifyBinarySensor(words: Words, objectId: string): SystemSensorKind | null {
  if (
    words.has('zigbee', 'zigbee2mqtt', 'zha') &&
    words.has('coordinator', 'coordonator', 'coordonatorul', 'coordinatore', 'coordinateur', 'bridge')
  ) {
    return 'zigbeeCoordinator';
  }
  if (
    objectId.includes('rpi_power') ||
    words.has('under voltage', 'undervoltage', 'power supply', 'sottotensione', 'subtensiune', 'sous tension')
  ) {
    return 'powerSupply';
  }
  if (words.has('backup', 'backups', 'snapshot', 'snapshots') && words.has('stale', 'vechi', 'invechite', 'obsolete', 'obsoleti', 'scaduti')) {
    return 'backupsStale';
  }
  if (words.has('internet')) {
    return 'internetConnection';
  }
  if (words.has('wan') && words.has('status', 'connection', 'connectivity', 'conexiune', 'stare', 'stato', 'etat')) {
    return 'wanStatus';
  }
  return null;
}

function classifyIp(words: Words, entity: MockEntityState, objectId: string, platform: string): SystemSensorKind | null {
  const named =
    platform === 'local_ip' ||
    platform === 'dnsip' ||
    objectId === 'local_ip' ||
    words.has('ip', 'ipv4', 'ipv6', 'myip', 'ip address', 'indirizzo ip', 'adresa ip', 'adresse ip');
  if (!named) {
    return null;
  }
  const value = text(entity.state);
  // "IP camera status" and friends carry the word but not an address.
  if (!looksLikeIpAddress(value)) {
    return null;
  }
  if (
    platform === 'dnsip' ||
    words.has('myip', 'external', 'public', 'wan', 'pubblico', 'publica', 'publique', 'extern', 'externa', 'externe', 'esterno')
  ) {
    return 'publicIp';
  }
  // A public address under a generic "IP" name is still the public one.
  if (platform !== 'local_ip' && IPV4_PATTERN.test(value) && !isPrivateIpv4(value)) {
    return 'publicIp';
  }
  return 'ipAddress';
}

/**
 * Returns the kind a Home Assistant entity plays on the System status page, or
 * null when it is not relevant. `platform` is the entity registry's integration
 * name, which settles a few ambiguous names when it is known.
 */
export function classifySystemSensor(
  entityId: string,
  entity: MockEntityState,
  platform?: string,
): SystemSensorKind | null {
  const dot = entityId.indexOf('.');
  if (dot <= 0) {
    return null;
  }
  const domain = entityId.slice(0, dot).toLowerCase();
  const objectId = entityId.slice(dot + 1).toLowerCase();
  const words = buildWords(objectId, text(entity.rawAttributes?.friendly_name));
  const plat = (platform ?? '').toLowerCase();

  if (domain === 'binary_sensor') {
    return classifyBinarySensor(words, objectId);
  }
  if (domain === 'input_datetime') {
    return words.has('zigbee') && words.contains('reset') ? 'zigbeeLastReset' : null;
  }
  if (domain !== 'sensor') {
    return null;
  }

  const unit = entityUnit(entity).toLowerCase();
  const deviceClass = entityDeviceClass(entity);
  const hasDataSizeUnit = DATA_SIZE_UNITS.has(unit);
  const hasRateUnit = unit.endsWith('/s');

  // Only the Supervisor names sensors this way; a known other integration
  // using the same suffix keeps its ordinary classification.
  const hassioStat = !plat || plat === 'hassio' ? classifyHassioStat(objectId) : null;
  if (hassioStat === 'excluded') {
    return null;
  }
  if (hassioStat) {
    return hassioStat;
  }

  if (
    /operating_system_(version|versiune|versione)$/.test(objectId) ||
    (words.has('operating system', 'sistem de operare', 'sistema operativo') &&
      words.has('version', 'versiune', 'versione') &&
      !words.has('newest', 'latest', 'noua', 'nuova', 'recente'))
  ) {
    return 'osVersion';
  }

  if (
    plat === 'speedtestdotnet' ||
    plat === 'fastdotcom' ||
    words.has('speedtest', 'speed test', 'fast com')
  ) {
    if (words.has('ping', 'latency', 'latenza', 'latenta')) {
      return 'speedPing';
    }
    if (isDownloadWord(words)) {
      return 'speedDownload';
    }
    if (isUploadWord(words)) {
      return 'speedUpload';
    }
    return null;
  }

  const ipKind = classifyIp(words, entity, objectId, plat);
  if (ipKind) {
    return ipKind;
  }

  if (
    plat === 'ping' ||
    words.has('latency', 'latenza', 'latenta', 'latence', 'ping', 'rtt', 'round trip')
  ) {
    // Min, max and deviation describe the spread; only the typical value is
    // a latency, and packet loss is not one at all.
    if (
      words.has('min', 'minimum', 'minim', 'minima', 'max', 'maximum', 'maxim', 'massima', 'mdev', 'deviation', 'jitter', 'abatere', 'loss', 'pierdere')
    ) {
      return null;
    }
    if (unit && !['ms', 's', 'us', 'µs', 'μs'].includes(unit)) {
      return null;
    }
    return 'latency';
  }

  if (plat === 'backup' || words.has('backup', 'backups', 'snapshot', 'copie de siguranta', 'sauvegarde')) {
    // An enum such as "backup manager state: idle" is never a date.
    const isTimestamp = deviceClass === 'timestamp' || looksLikeTimestamp(text(entity.state));
    if (words.has('next', 'prossimo', 'urmator', 'urmatorul', 'urmatoarea', 'prochaine', 'prochain')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
      return isTimestamp ? 'backupNext' : null;
    }
    if (words.has('size', 'dimensione', 'dimensiune', 'taille') || hasDataSizeUnit) {
      return 'backupSize';
    }
    return isTimestamp ? 'backupTimestamp' : null;
  }

  const temperatureNamed = words.has('temp', 'temperature', 'temperatura', 'temperatur');
  const temperatureMeasured = deviceClass === 'temperature' || TEMPERATURE_UNITS.has(unit);
  // "SoC temp" is how a Raspberry Pi names its processor, but "SoC" alone is a
  // battery's state of charge, so it only counts next to a temperature.
  if ((isCpuWord(words) || words.has('soc')) && (temperatureNamed || temperatureMeasured) && unit !== '%') {
    return 'processorTemperature';
  }

  if (words.has('swap')) {
    if (isFreeWord(words)) {
      return null;
    }
    if (unit === '%') {
      return 'swapUsage';
    }
    return hasDataSizeUnit ? 'swapUse' : null;
  }

  if (words.has('disk', 'disco', 'disc', 'disque')) {
    if (words.has('total')) {
      return hasDataSizeUnit ? 'diskTotal' : null;
    }
    if (isFreeWord(words)) {
      return hasDataSizeUnit ? 'diskFree' : null;
    }
    if (unit === '%') {
      return 'diskUsage';
    }
    return hasDataSizeUnit ? 'diskUse' : null;
  }

  if (words.has('memory', 'memoria', 'memorie', 'memoire', 'ram')) {
    if (isFreeWord(words)) {
      return hasDataSizeUnit ? 'memoryFree' : null;
    }
    if (unit === '%') {
      return 'memoryUsage';
    }
    return hasDataSizeUnit ? 'memoryUse' : null;
  }

  if (words.has('load', 'carico', 'incarcare', 'charge') && unit !== '%') {
    if (words.has('15m', '15 min', '15min', '15 minute', '15 minutes', '15 minuti')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
      return 'load15m';
    }
    if (words.has('5m', '5 min', '5min', '5 minute', '5 minutes', '5 minuti')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
      return 'load5m';
    }
    if (words.has('1m', '1 min', '1min', '1 minute', '1 minuto')) {
      return 'load1m';
    }
  }

  if (isCpuWord(words) && deviceClass !== 'battery') {
    // Frequency sensors (GHz) share the name but not the meaning.
    const usageNamed = words.has('use', 'usage', 'utilization', 'percent', 'utilizzo', 'utilizare', 'utilisation');
    return unit === '%' || (!unit && usageNamed) ? 'processorUse' : null;
  }

  if (words.has('uptime', 'last boot', 'ultimo avvio', 'ultima pornire', 'dernier demarrage')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
    return 'uptime';
  }

  // Throughput only: "Network in eth0" is a byte counter that only grows.
  // Outbound first: the Italian "in uscita" contains the word "in" as well.
  if (hasRateUnit && words.has('throughput', 'network', 'rete', 'retea', 'reseau')) {
    if (words.has('out', 'iesire', 'uscita', 'sortant', 'sent')) {
      return 'networkOut';
    }
    if (words.has('in', 'intrare', 'entrata', 'entrant', 'received')) {
      return 'networkIn';
    }
  }

  return null;
}

/**
 * Ranks entities that claim the same kind. The score only compares entities
 * within one kind, so the absolute numbers mean nothing on their own.
 */
export function scoreSystemSensor(
  entityId: string,
  entity: MockEntityState,
  kind: SystemSensorKind,
  platform?: string,
): number {
  const id = entityId.toLowerCase();
  const objectId = id.slice(id.indexOf('.') + 1);
  const plat = (platform ?? '').toLowerCase();
  const words = buildWords(objectId, text(entity.rawAttributes?.friendly_name));
  let score = 0;

  if (!isUsableState(entity)) {
    score -= 200;
  }
  const isSystemMonitor = id.startsWith('sensor.system_monitor_') || plat === 'systemmonitor';
  if (HOST_KINDS.has(kind) && isSystemMonitor) {
    score += 100;
  }
  if (plat === 'mobile_app') {
    // A phone reports its own addresses and hardware, not the server's.
    score -= 80;
  }

  switch (kind) {
    case 'ipAddress': {
      if (plat === 'local_ip' || objectId === 'local_ip') {
        score += 120;
      } else if (isSystemMonitor) {
        score += 60;
      }
      if (words.has('wifi', 'wi fi', 'wlan')) {
        score -= 30;
      }
      // Loopback and container bridges have addresses nobody can reach.
      if (words.has('lo') || words.contains('docker', 'veth', 'hassio')) {
        score -= 40;
      }
      if (text(entity.state).includes(':')) {
        score -= 20;
      }
      break;
    }
    case 'publicIp': {
      if (plat === 'dnsip' || plat === 'upnp' || words.has('router', 'myip')) {
        score += 40;
      }
      break;
    }
    case 'latency': {
      if (plat === 'ping' || words.has('round trip')) {
        score += 100;
      }
      if (words.has('average', 'avg', 'mean', 'medie', 'media', 'moyen', 'moyenne')) {
        score += 40;
      }
      break;
    }
    case 'backupTimestamp': {
      if (words.has('last successful', 'ultimul reusit', 'ultimo riuscito', 'dernier reussi') || id.includes('last_successful')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
        score += 100;
      } else if (words.has('last', 'ultimo', 'ultimul', 'ultima', 'dernier', 'derniere')) { // i18n-audit-ignore: matched against entity names Home Assistant writes
        score += 20;
      }
      if (words.has('attempted', 'incercat', 'tentato', 'tentee')) {
        score -= 40;
      }
      if (plat === 'backup') {
        score += 10;
      }
      break;
    }
    case 'networkIn':
    case 'networkOut': {
      // Virtual interfaces carry container traffic, not the house's.
      if (words.has('lo') || words.contains('docker', 'veth', 'hassio')) {
        score -= 60;
      }
      break;
    }
    case 'uptime': {
      // Routers and plugs report their own uptime; the host's boot time or
      // Home Assistant's start time is the one this page is about.
      if (plat === 'uptime' || objectId === 'uptime' || words.has('last boot')) {
        score += 50;
      }
      break;
    }
    case 'internetConnection': {
      if (plat === 'ping') {
        score += 20;
      }
      break;
    }
    default:
      break;
  }
  return score;
}

function compareMatches(first: SystemSensorMatch, second: SystemSensorMatch) {
  // Shorter ids win ties: the root disk or the plain "Memory use" is usually
  // the base name, and mount points or interfaces are appended to it.
  return (
    second.score - first.score ||
    first.entityId.length - second.entityId.length ||
    first.entityId.localeCompare(second.entityId)
  );
}

export function pickSystemSensors(
  haStates: MockEntityStateMap,
  entityRegistry: HaEntityRegistryEntry[] = [],
): SystemSensorMatch[] {
  const platformByEntity = new Map<string, string>();
  entityRegistry.forEach((entry) => {
    if (entry.platform) {
      platformByEntity.set(entry.entityId, entry.platform);
    }
  });
  const matches: SystemSensorMatch[] = [];
  Object.entries(haStates).forEach(([entityId, entity]) => {
    const platform = platformByEntity.get(entityId);
    const kind = classifySystemSensor(entityId, entity, platform);
    if (kind) {
      matches.push({ entityId, entity, kind, platform, score: scoreSystemSensor(entityId, entity, kind, platform) });
    }
  });
  return matches.sort(compareMatches);
}

export function pickPreferredSensor(matches: SystemSensorMatch[], kind: SystemSensorKind): SystemSensorMatch | null {
  return matches.filter((match) => match.kind === kind).sort(compareMatches)[0] ?? null;
}

/** Converts a latency reading to milliseconds, or null when it is not believable. */
export function normalizeLatencyMs(value: number | null, unit: string): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  const normalizedUnit = unit.trim().toLowerCase();
  const ms =
    normalizedUnit === 's'
      ? value * 1000
      : normalizedUnit === 'us' || normalizedUnit === 'µs' || normalizedUnit === 'μs'
        ? value / 1000
        : value;
  return ms > 0 && ms <= MAX_PLAUSIBLE_LATENCY_MS ? ms : null;
}

export type LatencyPick = {
  match: SystemSensorMatch;
  ms: number;
};

/**
 * The best believable latency: a dedicated sensor (ping integration first),
 * then a speed test's ping as a last resort. A sensor whose current value is a
 * failure sentinel is skipped rather than shown.
 */
export function pickLatencySensor(matches: SystemSensorMatch[]): LatencyPick | null {
  for (const kind of ['latency', 'speedPing'] as const) {
    const candidates = matches.filter((match) => match.kind === kind).sort(compareMatches);
    for (const match of candidates) {
      const ms = normalizeLatencyMs(parseNumericState(match.entity), entityUnit(match.entity));
      if (ms !== null) {
        return { match, ms };
      }
    }
  }
  return null;
}

export type BinaryHealth = 'ok' | 'problem' | 'unknown';

const ON_MEANS_OK_CLASSES = new Set(['connectivity', 'running', 'power', 'plug', 'presence']);
const ON_MEANS_PROBLEM_CLASSES = new Set(['problem', 'safety', 'smoke', 'gas', 'heat', 'cold']);

/**
 * Whether a binary sensor reports trouble. The device class decides which
 * state is the bad one ("problem" on = trouble, "connectivity" on = fine);
 * without one, a negative name such as "coordinator down" or "coordonator
 * oprit" means on is the bad state.
 */
export function binaryHealth(match: Pick<SystemSensorMatch, 'entityId' | 'entity'>): BinaryHealth {
  const state = text(match.entity.state).toLowerCase();
  if (state !== 'on' && state !== 'off') {
    return 'unknown';
  }
  const deviceClass = entityDeviceClass(match.entity);
  let onMeansProblem: boolean;
  if (ON_MEANS_PROBLEM_CLASSES.has(deviceClass)) {
    onMeansProblem = true;
  } else if (ON_MEANS_OK_CLASSES.has(deviceClass)) {
    onMeansProblem = false;
  } else {
    const objectId = match.entityId.slice(match.entityId.indexOf('.') + 1);
    const words = buildWords(objectId, text(match.entity.rawAttributes?.friendly_name));
    onMeansProblem = words.has(
      'down', 'offline', 'oprit', 'stale', 'fault', 'error', 'problem', 'problema', 'eroare',
      'under voltage', 'undervoltage', 'disconnected', 'deconectat',
    );
  }
  const isOn = state === 'on';
  return isOn === onMeansProblem ? 'problem' : 'ok';
}

/**
 * A point in time from a timestamp sensor or an input_datetime helper, in ms.
 * input_datetime states have no zone ("2026-09-28 14:03:00"), so its own
 * `timestamp` attribute, already in epoch seconds, is preferred.
 */
export function resolveTimestampMs(entity: MockEntityState): number | null {
  const epochSeconds = entity.rawAttributes?.timestamp;
  if (typeof epochSeconds === 'number' && Number.isFinite(epochSeconds) && epochSeconds > 0) {
    return epochSeconds * 1000;
  }
  const raw = text(entity.state);
  if (!raw || UNAVAILABLE_STATES.has(raw.toLowerCase())) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return null;
  }
  const parsed = Date.parse(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Installed Core and OS versions, read from the Supervisor's update entities.
 * They exist on every Home Assistant OS install, so they stand in when the
 * dedicated version sensors are disabled.
 */
export function findHomeAssistantVersions(haStates: MockEntityStateMap): { core: string | null; os: string | null } {
  let core: string | null = null;
  let os: string | null = null;
  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('update.')) {
      return;
    }
    const installed = text(entity.rawAttributes?.installed_version);
    if (!installed) {
      return;
    }
    const words = buildWords(entityId.slice('update.'.length), text(entity.rawAttributes?.friendly_name));
    if (!core && words.has('home assistant core')) {
      core = installed;
    } else if (!os && words.has('home assistant operating system')) {
      os = installed;
    }
  });
  return { core, os };
}

const BYTE_SCALE_DECIMAL = ['B', 'kB', 'MB', 'GB', 'TB'];
const BYTE_SCALE_BINARY = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
const BIT_SCALE = ['bit', 'kbit', 'Mbit', 'Gbit', 'Tbit'];

type Scale = { units: string[]; base: number; exponent: number };

function resolveScale(unit: string): Scale | null {
  const normalized = unit.trim().toLowerCase();
  const findIn = (units: string[], base: number): Scale | null => {
    const exponent = units.findIndex((candidate) => candidate.toLowerCase() === normalized);
    return exponent >= 0 ? { units, base, exponent } : null;
  };
  return findIn(BIT_SCALE, 1000) ?? findIn(BYTE_SCALE_BINARY, 1024) ?? findIn(BYTE_SCALE_DECIMAL, 1000);
}

// One decimal below 100, none above, in the reader's decimal separator:
// "2,5 GiB" in Romanian, "2.5 GiB" in English.
function roundForDisplay(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
    useGrouping: false,
  }).format(value);
}

function formatScaled(value: number, unit: string, suffix: string, locale: string): string {
  const scale = resolveScale(unit);
  // Zero has no magnitude to pick, and "0 B" would hide the unit the owner set.
  if (!scale || value === 0) {
    return `${roundForDisplay(value, locale)}${unit ? ` ${unit}${suffix}` : ''}`;
  }
  let scaled = value * scale.base ** scale.exponent;
  let exponent = 0;
  while (Math.abs(scaled) >= scale.base && exponent < scale.units.length - 1) {
    scaled /= scale.base;
    exponent += 1;
  }
  return `${roundForDisplay(scaled, locale)} ${scale.units[exponent]}${suffix}`;
}

/** "0.062 MB/s" reads better as "62 kB/s"; the unit family is kept. */
export function formatDataRate(value: number, unit: string, locale = 'en'): string {
  const trimmed = unit.trim();
  if (!trimmed.endsWith('/s')) {
    return formatScaled(value, trimmed, '', locale);
  }
  return formatScaled(value, trimmed.slice(0, -2), '/s', locale);
}

/** "2585.7 MiB" reads better as "2.5 GiB"; the unit family is kept. */
export function formatDataSize(value: number, unit: string, locale = 'en'): string {
  return formatScaled(value, unit.trim(), '', locale);
}
