// The smaller questions classifySystemSensor asks: Supervisor statistics,
// binary sensors, IP addresses, and the word groups several kinds share.

import type { HaEntityState } from '../../../types/ha';
import { IPV4_PATTERN, isPrivateIpv4, looksLikeIpAddress } from './ipAddress';
import { text, type Words } from './sensorText';
import type { SystemSensorKind } from './systemSensorKinds';

export function looksLikeTimestamp(value: string): boolean {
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

export function classifyHassioStat(objectId: string): SystemSensorKind | 'excluded' | null {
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

export function isDownloadWord(words: Words) {
  return words.has('download', 'descarcare', 'scaricamento', 'telechargement', 'descarga');
}

export function isUploadWord(words: Words) {
  return words.has('upload', 'incarcare', 'caricamento', 'envoi', 'televersement', 'carga');
}

export function isFreeWord(words: Words) {
  return words.has('free', 'available', 'liber', 'libera', 'libero', 'libre', 'disponibil', 'disponibile', 'disponible');
}

export function isCpuWord(words: Words) {
  return words.has('cpu', 'processor', 'processore', 'procesor', 'procesorului', 'processeur');
}

export function classifyBinarySensor(words: Words, objectId: string): SystemSensorKind | null {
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

export function classifyIp(words: Words, entity: HaEntityState, objectId: string, platform: string): SystemSensorKind | null {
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
