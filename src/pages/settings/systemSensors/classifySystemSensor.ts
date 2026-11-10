// Decides which kind, if any, one Home Assistant entity plays on the System
// status page. One long function on purpose: the order of the checks matters.

import type { HaEntityState } from '../../../types/ha';
import {
  classifyBinarySensor,
  classifyHassioStat,
  classifyIp,
  isCpuWord,
  isDownloadWord,
  isFreeWord,
  isUploadWord,
  looksLikeTimestamp,
} from './classifySensorParts';
import { entityDeviceClass, entityUnit } from './sensorEntityRead';
import { buildWords, text } from './sensorText';
import type { SystemSensorKind } from './systemSensorKinds';

const DATA_SIZE_UNITS = new Set(['b', 'kb', 'kib', 'mb', 'mib', 'gb', 'gib', 'tb', 'tib']);
const TEMPERATURE_UNITS = new Set(['°c', '°f', 'k', 'c', 'f', '℃', '℉']);

/**
 * Returns the kind a Home Assistant entity plays on the System status page, or
 * null when it is not relevant. `platform` is the entity registry's integration
 * name, which settles a few ambiguous names when it is known.
 */
export function classifySystemSensor(
  entityId: string,
  entity: HaEntityState,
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
