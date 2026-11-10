import { describe, expect, it } from 'vitest';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import { binaryHealth } from './systemSensors/binaryHealth';
import { classifySystemSensor } from './systemSensors/classifySystemSensor';
import { findHomeAssistantVersions } from './systemSensors/homeAssistantVersions';
import { formatDataRate, formatDataSize } from './systemSensors/dataFormat';
import { isPrivateIpv4 } from './systemSensors/ipAddress';
import { normalizeLatencyMs, pickLatencySensor } from './systemSensors/sensorLatency';
import { pickPreferredSensor, pickSystemSensors } from './systemSensors/pickSystemSensors';
import { resolveTimestampMs } from './systemSensors/sensorEntityRead';
import { must } from '../../test/must';

function entity(
  state: string,
  options: { unit?: string; name?: string; deviceClass?: string; attributes?: Record<string, unknown> } = {},
): HaEntityState {
  return {
    state,
    unit: options.unit,
    rawAttributes: {
      ...(options.name ? { friendly_name: options.name } : {}),
      ...(options.deviceClass ? { device_class: options.deviceClass } : {}),
      ...(options.unit ? { unit_of_measurement: options.unit } : {}),
      ...options.attributes,
    },
  };
}

// A trimmed copy of the Raspberry Pi install the page was misreading.
const liveStates: HaEntityStateMap = {
  // Add-on statistics listed first on purpose: they used to win by position.
  'sensor.music_assistant_server_beta_memory_percent': entity('5.79', { unit: '%', name: 'Music Assistant Server (beta) Memory percent' }),
  'sensor.music_assistant_server_beta_cpu_percent': entity('0.04', { unit: '%', name: 'Music Assistant Server (beta) CPU percent' }),
  'sensor.appdaemon_procentul_cpu': entity('0.3', { unit: '%', name: 'AppDaemon Procentul CPU' }),
  'sensor.appdaemon_procent_de_memorie': entity('1.2', { unit: '%', name: 'AppDaemon Procent de memorie' }),
  'sensor.system_monitor_processor_use': entity('2', { unit: '%', name: 'System Monitor Processor use' }),
  'sensor.cpu_temp': entity('43', { unit: '°C', name: 'CPU Temp' }),
  'sensor.system_monitor_memory_usage': entity('32.5', { unit: '%', name: 'System Monitor Memory usage' }),
  'sensor.system_monitor_memory_use': entity('2585.7', { unit: 'MiB', name: 'System Monitor Memory use' }),
  'sensor.system_monitor_memory_free': entity('5366.7', { unit: 'MiB', name: 'System Monitor Memory free' }),
  'sensor.system_monitor_disk_usage': entity('70.8', { unit: '%', name: 'System Monitor Disk usage /' }),
  'sensor.system_monitor_disk_use': entity('18.8', { unit: 'GiB', name: 'System Monitor Disk use /' }),
  'sensor.system_monitor_disk_free': entity('7.8', { unit: 'GiB', name: 'System Monitor Disk free /' }),
  'sensor.system_monitor_last_boot': entity('2026-09-20T08:00:00+00:00', { name: 'System Monitor Uptime', deviceClass: 'timestamp' }),
  'sensor.system_monitor_load_1m': entity('0.34', { name: 'System Monitor Load (1m)' }),
  'sensor.system_monitor_load_5m': entity('2.72', { name: 'System Monitor Load (5m)' }),
  'sensor.system_monitor_load_15m': entity('2.22', { name: 'System Monitor Load (15m)' }),
  'sensor.system_monitor_swap_use': entity('0.0', { unit: 'MiB', name: 'System Monitor Swap use' }),
  'sensor.system_monitor_network_throughput_in_end0': entity('0.062', { unit: 'MB/s', name: 'System Monitor Network throughput in end0' }),
  'sensor.system_monitor_network_throughput_out_end0': entity('0.009', { unit: 'MB/s', name: 'System Monitor Network throughput out end0' }),
  'sensor.system_monitor_network_in_end0': entity('9120.4', { unit: 'MiB', name: 'System Monitor Network in end0' }),
  'sensor.8_8_8_8_round_trip_time_maximum': entity('9.1', { unit: 'ms', name: '8.8.8.8 Round-trip time maximum' }),
  'sensor.8_8_8_8_round_trip_time_minimum': entity('5.2', { unit: 'ms', name: '8.8.8.8 Round-trip time minimum' }),
  'sensor.8_8_8_8_round_trip_time_average': entity('6.178', { unit: 'ms', name: '8.8.8.8 Round-trip time average' }),
  'binary_sensor.internet_connection': entity('on', { name: 'Internet connection', deviceClass: 'connectivity' }),
  'sensor.speedtest_descarcare': entity('47.74', { unit: 'Mbit/s', name: 'SpeedTest Descărcare' }),
  'sensor.speedtest_incarcare': entity('24.04', { unit: 'Mbit/s', name: 'SpeedTest Încărcare' }),
  'sensor.speedtest_ping': entity('1800000', { unit: 'ms', name: 'SpeedTest Ping' }),
  'sensor.tp_link_router_external_ip': entity('188.26.38.33', { name: 'TP-Link router External IP' }),
  'sensor.local_ip': entity('192.168.1.50', { name: 'Local IP' }),
  'binary_sensor.tp_link_router_wan_status': entity('on', { name: 'TP-Link router WAN status', deviceClass: 'connectivity' }),
  'sensor.tp_link_router_download_speed': entity('12.1', { unit: 'KiB/s', name: 'TP-Link router Download speed' }),
  'binary_sensor.rpi_power_status': entity('off', { name: 'RPi Power status', deviceClass: 'problem' }),
  'sensor.backup_backup_manager_state': entity('idle', { name: 'Backup Backup Manager state', deviceClass: 'enum' }),
  'sensor.backup_last_attempted_automatic_backup': entity('2026-09-29T03:10:00+00:00', { deviceClass: 'timestamp' }),
  'sensor.backup_last_successful_automatic_backup': entity('2026-09-29T03:12:00+00:00', { deviceClass: 'timestamp' }),
  'sensor.backup_next_scheduled_automatic_backup': entity('2026-09-30T03:10:00+00:00', { deviceClass: 'timestamp' }),
  'binary_sensor.backups_stale': entity('off', { name: 'Backups Stale', deviceClass: 'problem' }),
  'sensor.backup_state': entity('backed_up', { name: 'Backup State' }),
  'binary_sensor.zigbee_coordinator_down': entity('off', { name: 'Zigbee coordonator oprit', deviceClass: 'problem' }),
  'input_datetime.zigbee_last_radio_reset': entity('2026-09-28 14:03:00', {
    name: 'Zigbee ultima resetare radio',
    attributes: { timestamp: 1_790_604_180 },
  }),
  'sensor.home_assistant_core_cpu_percent': entity('3.1', { unit: '%', name: 'Home Assistant Core CPU percent' }),
  'sensor.home_assistant_core_memory_percent': entity('12.4', { unit: '%', name: 'Home Assistant Core Memory percent' }),
  'sensor.home_assistant_supervisor_cpu_percent': entity('0.8', { unit: '%', name: 'Home Assistant Supervisor CPU percent' }),
  'sensor.home_assistant_operating_system_version': entity('16.2', { name: 'Home Assistant Operating System Version' }),
  'sensor.home_assistant_operating_system_newest_version': entity('16.3', { name: 'Home Assistant Operating System Newest version' }),
  'sensor.phone_battery_soc': entity('81', { unit: '%', name: 'Phone battery SoC', deviceClass: 'battery' }),
};

describe('classifySystemSensor', () => {
  it.each([
    ['sensor.cpu_temp', 'processorTemperature'],
    ['sensor.system_monitor_processor_use', 'processorUse'],
    ['sensor.system_monitor_memory_usage', 'memoryUsage'],
    ['sensor.system_monitor_memory_use', 'memoryUse'],
    ['sensor.system_monitor_memory_free', 'memoryFree'],
    ['sensor.system_monitor_disk_usage', 'diskUsage'],
    ['sensor.system_monitor_disk_use', 'diskUse'],
    ['sensor.system_monitor_disk_free', 'diskFree'],
    ['sensor.system_monitor_last_boot', 'uptime'],
    ['sensor.system_monitor_load_1m', 'load1m'],
    ['sensor.system_monitor_load_5m', 'load5m'],
    ['sensor.system_monitor_load_15m', 'load15m'],
    ['sensor.system_monitor_swap_use', 'swapUse'],
    ['sensor.system_monitor_network_throughput_in_end0', 'networkIn'],
    ['sensor.system_monitor_network_throughput_out_end0', 'networkOut'],
    ['sensor.8_8_8_8_round_trip_time_average', 'latency'],
    ['binary_sensor.internet_connection', 'internetConnection'],
    ['binary_sensor.tp_link_router_wan_status', 'wanStatus'],
    ['sensor.speedtest_descarcare', 'speedDownload'],
    ['sensor.speedtest_incarcare', 'speedUpload'],
    ['sensor.speedtest_ping', 'speedPing'],
    ['sensor.local_ip', 'ipAddress'],
    ['sensor.tp_link_router_external_ip', 'publicIp'],
    ['binary_sensor.rpi_power_status', 'powerSupply'],
    ['sensor.backup_last_successful_automatic_backup', 'backupTimestamp'],
    ['sensor.backup_next_scheduled_automatic_backup', 'backupNext'],
    ['binary_sensor.backups_stale', 'backupsStale'],
    ['binary_sensor.zigbee_coordinator_down', 'zigbeeCoordinator'],
    ['input_datetime.zigbee_last_radio_reset', 'zigbeeLastReset'],
    ['sensor.home_assistant_core_cpu_percent', 'coreCpu'],
    ['sensor.home_assistant_core_memory_percent', 'coreMemory'],
    ['sensor.home_assistant_operating_system_version', 'osVersion'],
  ])('classifies %s as %s', (entityId, kind) => {
    expect(classifySystemSensor(entityId, must(liveStates[entityId], entityId))).toBe(kind);
  });

  it.each([
    // Per-add-on and Supervisor statistics are never the host's numbers.
    'sensor.music_assistant_server_beta_memory_percent',
    'sensor.music_assistant_server_beta_cpu_percent',
    'sensor.appdaemon_procentul_cpu',
    'sensor.appdaemon_procent_de_memorie',
    'sensor.home_assistant_supervisor_cpu_percent',
    // The spread of a ping, not its typical value.
    'sensor.8_8_8_8_round_trip_time_maximum',
    'sensor.8_8_8_8_round_trip_time_minimum',
    // An enum and an add-on status are not backup dates.
    'sensor.backup_backup_manager_state',
    'sensor.backup_state',
    // A byte counter is not a throughput; router WAN traffic is not the host's.
    'sensor.system_monitor_network_in_end0',
    'sensor.tp_link_router_download_speed',
    'sensor.home_assistant_operating_system_newest_version',
    // A battery's state of charge is not a processor.
    'sensor.phone_battery_soc',
  ])('ignores %s', (entityId) => {
    expect(classifySystemSensor(entityId, must(liveStates[entityId], entityId))).toBeNull();
  });

  it('recognises processor temperature by unit or device class next to a processor word', () => {
    expect(classifySystemSensor('sensor.system_monitor_processor_temperature', entity('51', { unit: '°C', deviceClass: 'temperature' }))).toBe(
      'processorTemperature',
    );
    expect(classifySystemSensor('sensor.rpi_soc_temp', entity('48.2', { unit: '°C' }))).toBe('processorTemperature');
    expect(classifySystemSensor('sensor.processor', entity('44', { deviceClass: 'temperature' }))).toBe('processorTemperature');
    // A processor word with a percent unit stays a usage.
    expect(classifySystemSensor('sensor.cpu', entity('12', { unit: '%' }))).toBe('processorUse');
    // Clock speed is neither.
    expect(classifySystemSensor('sensor.cpu_speed', entity('1.8', { unit: 'GHz' }))).toBeNull();
  });

  it('keeps the add-on suffix rule to the Supervisor when the registry names another integration', () => {
    expect(classifySystemSensor('sensor.glances_cpu_percent', entity('14', { unit: '%' }), 'glances')).toBe('processorUse');
    expect(classifySystemSensor('sensor.glances_cpu_percent', entity('14', { unit: '%' }), 'hassio')).toBeNull();
  });

  it('only calls something an IP when its value is an address', () => {
    expect(classifySystemSensor('sensor.ip_camera_status', entity('streaming'))).toBeNull();
    expect(classifySystemSensor('sensor.myip', entity('188.26.38.33'), 'dnsip')).toBe('publicIp');
    // A public address under a generic name is still the public one.
    expect(classifySystemSensor('sensor.router_ip', entity('188.26.38.33'))).toBe('publicIp');
    expect(classifySystemSensor('sensor.router_ip', entity('192.168.1.1'))).toBe('ipAddress');
  });

  it('reads Romanian and Italian names with or without diacritics', () => {
    expect(classifySystemSensor('sensor.gazda_memorie_libera', entity('1024', { unit: 'MiB', name: 'Gazdă memorie liberă' }))).toBe(
      'memoryFree',
    );
    expect(classifySystemSensor('sensor.temperatura_processore', entity('55', { unit: '°C', name: 'Temperatura processore' }))).toBe(
      'processorTemperature',
    );
    expect(classifySystemSensor('sensor.home_assistant_core_procentul_cpu', entity('2', { unit: '%' }))).toBe('coreCpu');
  });
});

describe('pickPreferredSensor', () => {
  const matches = pickSystemSensors(liveStates);

  it('takes the host meters from System Monitor, not from an add-on listed earlier', () => {
    expect(pickPreferredSensor(matches, 'memoryUsage')?.entityId).toBe('sensor.system_monitor_memory_usage');
    expect(pickPreferredSensor(matches, 'processorUse')?.entityId).toBe('sensor.system_monitor_processor_use');
    expect(pickPreferredSensor(matches, 'processorTemperature')?.entityId).toBe('sensor.cpu_temp');
  });

  it('prefers the local_ip integration and keeps the public address apart', () => {
    expect(pickPreferredSensor(matches, 'ipAddress')?.entity.state).toBe('192.168.1.50');
    expect(pickPreferredSensor(matches, 'publicIp')?.entity.state).toBe('188.26.38.33');
  });

  it('uses the last successful backup, never the attempted one or the manager state', () => {
    expect(pickPreferredSensor(matches, 'backupTimestamp')?.entityId).toBe('sensor.backup_last_successful_automatic_backup');
  });

  it('prefers System Monitor over a same-kind sensor from another source', () => {
    const states: HaEntityStateMap = {
      'sensor.a_host_memory_usage': entity('90', { unit: '%' }),
      'sensor.system_monitor_memory_usage': entity('30', { unit: '%' }),
    };
    expect(pickPreferredSensor(pickSystemSensors(states), 'memoryUsage')?.entityId).toBe('sensor.system_monitor_memory_usage');
    // The registry platform counts even when the id was renamed.
    const renamed: HaEntityStateMap = {
      'sensor.a_host_memory_usage': entity('90', { unit: '%' }),
      'sensor.pi_ram': entity('30', { unit: '%' }),
    };
    const registry = [{ entityId: 'sensor.pi_ram', platform: 'systemmonitor' }];
    expect(pickPreferredSensor(pickSystemSensors(renamed, registry), 'memoryUsage')?.entityId).toBe('sensor.pi_ram');
  });

  it('drops an unavailable candidate below an available one', () => {
    const states: HaEntityStateMap = {
      'sensor.system_monitor_processor_use': entity('unavailable', { unit: '%' }),
      'sensor.cpu_usage': entity('7', { unit: '%' }),
    };
    expect(pickPreferredSensor(pickSystemSensors(states), 'processorUse')?.entityId).toBe('sensor.cpu_usage');
  });

  it('reads the direction of Italian throughput names correctly', () => {
    expect(
      classifySystemSensor('sensor.rete_eth0_uscita', entity('0.2', { unit: 'MB/s', name: 'Velocità di rete in uscita eth0' })),
    ).toBe('networkOut');
    expect(
      classifySystemSensor('sensor.rete_eth0_entrata', entity('0.2', { unit: 'MB/s', name: 'Velocità di rete in entrata eth0' })),
    ).toBe('networkIn');
  });

  it("prefers Home Assistant's uptime over a router's", () => {
    const states: HaEntityStateMap = {
      'sensor.router_uptime': entity('86400', { unit: 's' }),
      'sensor.uptime': entity('2026-09-20T08:00:00+00:00', { deviceClass: 'timestamp' }),
    };
    expect(pickPreferredSensor(pickSystemSensors(states), 'uptime')?.entityId).toBe('sensor.uptime');
  });

  it('ranks a real interface above container bridges', () => {
    const states: HaEntityStateMap = {
      'sensor.system_monitor_network_throughput_in_docker0': entity('0.5', { unit: 'MB/s' }),
      'sensor.system_monitor_network_throughput_in_end0': entity('0.06', { unit: 'MB/s' }),
    };
    expect(pickPreferredSensor(pickSystemSensors(states), 'networkIn')?.entityId).toBe(
      'sensor.system_monitor_network_throughput_in_end0',
    );
  });
});

describe('pickLatencySensor', () => {
  it('reads the ping average and never the speed test sentinel', () => {
    const pick = pickLatencySensor(pickSystemSensors(liveStates));
    expect(pick?.match.entityId).toBe('sensor.8_8_8_8_round_trip_time_average');
    expect(pick?.ms).toBeCloseTo(6.178);
  });

  it('falls back to a plausible speed test ping and gives up on a sentinel', () => {
    const plausible = pickSystemSensors({ 'sensor.speedtest_ping': entity('18', { unit: 'ms', name: 'SpeedTest Ping' }) });
    expect(pickLatencySensor(plausible)?.ms).toBe(18);
    const sentinel = pickSystemSensors({ 'sensor.speedtest_ping': entity('1800000', { unit: 'ms', name: 'SpeedTest Ping' }) });
    expect(pickLatencySensor(sentinel)).toBeNull();
  });

  it('normalizes units and rejects impossible values', () => {
    expect(normalizeLatencyMs(0.012, 's')).toBeCloseTo(12);
    expect(normalizeLatencyMs(1_800_000, 'ms')).toBeNull();
    expect(normalizeLatencyMs(0, 'ms')).toBeNull();
    expect(normalizeLatencyMs(null, 'ms')).toBeNull();
  });
});

describe('binaryHealth', () => {
  it('follows the device class', () => {
    expect(binaryHealth({ entityId: 'binary_sensor.rpi_power_status', entity: entity('off', { deviceClass: 'problem' }) })).toBe('ok');
    expect(binaryHealth({ entityId: 'binary_sensor.rpi_power_status', entity: entity('on', { deviceClass: 'problem' }) })).toBe('problem');
    expect(binaryHealth({ entityId: 'binary_sensor.internet_connection', entity: entity('off', { deviceClass: 'connectivity' }) })).toBe(
      'problem',
    );
  });

  it('reads a negative name when there is no device class', () => {
    expect(binaryHealth({ entityId: 'binary_sensor.zigbee_coordinator_down', entity: entity('on') })).toBe('problem');
    expect(binaryHealth({ entityId: 'binary_sensor.zigbee_coordinator_down', entity: entity('off') })).toBe('ok');
    expect(binaryHealth({ entityId: 'binary_sensor.internet_connection', entity: entity('unavailable') })).toBe('unknown');
  });
});

describe('helpers', () => {
  it('reads timestamps from sensors and input_datetime helpers', () => {
    expect(resolveTimestampMs(must(liveStates['input_datetime.zigbee_last_radio_reset'], 'input_datetime.zigbee_last_radio_reset'))).toBe(1_790_604_180_000);
    expect(resolveTimestampMs(entity('2026-09-29T03:12:00+00:00'))).toBe(Date.parse('2026-09-29T03:12:00+00:00'));
    expect(resolveTimestampMs(entity('unknown'))).toBeNull();
    expect(resolveTimestampMs(entity('idle'))).toBeNull();
  });

  it('finds installed versions on the Supervisor update entities', () => {
    expect(
      findHomeAssistantVersions({
        'update.home_assistant_core_update': entity('off', { attributes: { installed_version: '2026.9.3' } }),
        'update.home_assistant_operating_system_update': entity('off', { attributes: { installed_version: '16.2' } }),
        'update.zigbee2mqtt_update': entity('on', { attributes: { installed_version: '2.1.0' } }),
      }),
    ).toEqual({ core: '2026.9.3', os: '16.2' });
    expect(findHomeAssistantVersions({})).toEqual({ core: null, os: null });
  });

  it('tells private from public addresses', () => {
    expect(isPrivateIpv4('192.168.1.50')).toBe(true);
    expect(isPrivateIpv4('172.30.32.1')).toBe(true);
    expect(isPrivateIpv4('188.26.38.33')).toBe(false);
  });

  it('formats rates and sizes in a readable magnitude of the same unit family', () => {
    expect(formatDataRate(0.062, 'MB/s')).toBe('62 kB/s');
    expect(formatDataRate(0.009, 'MB/s')).toBe('9 kB/s');
    expect(formatDataRate(47.74, 'Mbit/s')).toBe('47.7 Mbit/s');
    expect(formatDataRate(2048, 'KiB/s')).toBe('2 MiB/s');
    expect(formatDataSize(2585.7, 'MiB')).toBe('2.5 GiB');
    expect(formatDataSize(0, 'MiB')).toBe('0 MiB');
    expect(formatDataSize(18.8, 'GiB')).toBe('18.8 GiB');
  });

  it('writes the decimals the way the reader’s language does', () => {
    expect(formatDataSize(2585.7, 'MiB', 'ro')).toBe('2,5 GiB');
    expect(formatDataRate(47.74, 'Mbit/s', 'ro')).toBe('47,7 Mbit/s');
    expect(formatDataRate(47.74, 'Mbit/s', 'it')).toBe('47,7 Mbit/s');
    expect(formatDataRate(47.74, 'Mbit/s', 'en')).toBe('47.7 Mbit/s');
    // No thousands separator inside a reading: "1234 MB", not "1.234 MB".
    expect(formatDataSize(1234, 'MB', 'ro')).toBe('1,2 GB');
    expect(formatDataRate(512, 'Mbit/s', 'ro')).toBe('512 Mbit/s');
  });
});
