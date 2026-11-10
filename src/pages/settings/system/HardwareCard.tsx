// The System page's hardware and services card: power supply, the Zigbee
// coordinator, Home Assistant Core and the operating system. It draws
// nothing when none of their sensors exists.

import { MonitorCog, Radio, Server, Zap } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { isUsableState, resolveTimestampMs } from '../systemSensors/sensorEntityRead';
import type { BinaryHealth } from '../systemSensors/binaryHealth';
import { normalizeText } from '../settingsText';
import { healthTone } from '../statusTone';
import { formatDateTime, formatPercent } from './systemFormat';
import { numericReading, type SystemReadings } from './systemReadingsModel';
import { BentoCard } from './parts/BentoCard';
import { ReadingTile, oddLastSpan, type ReadingTileEntry } from './parts/ReadingTile';

// Static class names, so Tailwind can see every one of them at build time.
const HARDWARE_GRID_COLUMNS: Record<number, string> = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };

export function HardwareCard({
  readings,
  powerHealth,
  zigbeeHealth,
  haVersions,
}: {
  readings: SystemReadings;
  powerHealth: BinaryHealth | null;
  zigbeeHealth: BinaryHealth | null;
  haVersions: { core: string | null; os: string | null };
}) {
  const { locale, t, formatNumber } = useI18n();
  const { zigbeeLastReset, coreCpu, coreMemory, osVersionSensor } = readings;

  const zigbeeResetMs = zigbeeLastReset ? resolveTimestampMs(zigbeeLastReset.entity) : null;
  const coreCpuValue = numericReading(coreCpu);
  const coreMemoryValue = numericReading(coreMemory);
  const coreUsageLabel = [
    coreCpuValue === null ? null : `CPU ${formatPercent(coreCpuValue, formatNumber)}`,
    coreMemoryValue === null ? null : `RAM ${formatPercent(coreMemoryValue, formatNumber)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const osVersionLabel =
    (osVersionSensor && isUsableState(osVersionSensor.entity) ? normalizeText(osVersionSensor.entity.state) : '') ||
    haVersions.os ||
    '';

  const hardwareTiles: ReadingTileEntry[] = [];
  if (powerHealth) {
    hardwareTiles.push({
      key: 'power',
      icon: Zap,
      label: t('settings.system.powerSupply'),
      value:
        powerHealth === 'ok'
          ? t('settings.system.powerSupplyOk')
          : powerHealth === 'problem'
            ? t('settings.system.powerSupplyLow')
            : t('settings.common.unknown'),
      tone: healthTone(powerHealth),
    });
  }
  if (zigbeeHealth) {
    hardwareTiles.push({
      key: 'zigbee',
      icon: Radio,
      label: t('settings.system.zigbee'),
      value:
        zigbeeHealth === 'ok'
          ? t('settings.system.zigbeeRunning')
          : zigbeeHealth === 'problem'
            ? t('settings.system.zigbeeDown')
            : t('settings.common.unknown'),
      hint:
        zigbeeResetMs === null
          ? undefined
          : t('settings.system.zigbeeLastReset', { date: formatDateTime(new Date(zigbeeResetMs), locale) }),
      tone: healthTone(zigbeeHealth),
    });
  }
  if (coreUsageLabel || haVersions.core) {
    hardwareTiles.push({
      key: 'core',
      icon: Server,
      label: 'Home Assistant Core',
      value: coreUsageLabel || haVersions.core || '',
      hint: coreUsageLabel && haVersions.core ? t('settings.system.version', { version: haVersions.core }) : undefined,
    });
  }
  if (osVersionLabel) {
    hardwareTiles.push({ key: 'os', icon: MonitorCog, label: t('settings.system.operatingSystem'), value: osVersionLabel });
  }

  if (hardwareTiles.length === 0) {
    return null;
  }
  return (
    <BentoCard
      icon={MonitorCog}
      title={t('settings.system.hardware')}
      subtitle={t('settings.system.hardwareSubtitle')}
      className="sm:col-span-2 lg:col-span-6"
    >
      <div
        className={`grid grid-cols-1 gap-3 ${hardwareTiles.length > 1 ? 'sm:grid-cols-2' : ''} ${
          HARDWARE_GRID_COLUMNS[Math.min(hardwareTiles.length, 4)] ?? ''
        }`}
      >
        {hardwareTiles.map(({ key, ...tile }, index) => (
          <ReadingTile
            key={key}
            {...tile}
            className={oddLastSpan(index, hardwareTiles.length, 'sm:col-span-2 lg:col-span-1')}
          />
        ))}
      </div>
    </BentoCard>
  );
}
