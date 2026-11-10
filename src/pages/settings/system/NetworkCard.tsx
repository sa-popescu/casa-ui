// The System page's network card: addresses, the internet link and uptime,
// the host's traffic, the latency trend and the last speed test.

import {
  ArrowDown,
  ArrowUp,
  Clock,
  Gauge,
  Globe,
  Network,
  Router,
  Timer,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { entityUnit, isUsableState, parseNumericState } from '../systemSensors/sensorEntityRead';
import { normalizeLatencyMs } from '../systemSensors/sensorLatency';
import type { BinaryHealth } from '../systemSensors/binaryHealth';
import { normalizeText } from '../settingsText';
import { healthTone } from '../statusTone';
import { formatDateTime, formatDurationFromMs, formatLatency, rateLabel } from './systemFormat';
import type { SystemReadings } from './systemReadingsModel';
import { BentoCard } from './parts/BentoCard';
import { MiniSparkline } from './parts/MiniSparkline';
import { ReadingTile, oddLastSpan, type ReadingTileEntry } from './parts/ReadingTile';

// Static class names, so Tailwind can see every one of them at build time.
const SPEED_GRID_COLUMNS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };

export function NetworkCard({
  readings,
  internetHealth,
  bootTimeMs,
  nowTick,
  latencyHistory,
}: {
  readings: SystemReadings;
  internetHealth: BinaryHealth | null;
  bootTimeMs: number | null;
  nowTick: number;
  latencyHistory: number[];
}) {
  const { locale, t, formatNumber } = useI18n();
  const { ipAddress, publicIp, networkIn, networkOut, speedDownload, speedUpload, speedPing, latencyPick } = readings;

  const uptimeLabel = bootTimeMs === null ? '—' : formatDurationFromMs(nowTick - bootTimeMs, t);
  const uptimeSince = bootTimeMs === null ? t('settings.common.unavailable') : t('settings.system.since', { date: formatDateTime(new Date(bootTimeMs), locale) });
  const ipLabel = ipAddress && isUsableState(ipAddress.entity) ? normalizeText(ipAddress.entity.state) : '';
  const publicIpLabel = publicIp && isUsableState(publicIp.entity) ? normalizeText(publicIp.entity.state) : '';
  const networkInLabel = rateLabel(networkIn, locale);
  const networkOutLabel = rateLabel(networkOut, locale);
  const speedDownloadLabel = rateLabel(speedDownload, locale);
  const speedUploadLabel = rateLabel(speedUpload, locale);
  // speedtest.net reports 1 800 000 ms when its ping failed; show nothing then.
  const speedPingMs = speedPing
    ? normalizeLatencyMs(parseNumericState(speedPing.entity), entityUnit(speedPing.entity))
    : null;
  const hasSpeedTest = speedDownloadLabel !== null || speedUploadLabel !== null;

  // Each reading appears only when its sensor exists, so an install without a
  // public IP or a ping sensor shows fewer tiles instead of placeholders.
  const networkTiles: ReadingTileEntry[] = [];
  if (ipLabel) {
    networkTiles.push({ key: 'local-ip', icon: Wifi, label: t('settings.system.localIp'), value: ipLabel });
  }
  if (publicIpLabel) {
    networkTiles.push({ key: 'public-ip', icon: Globe, label: t('settings.system.publicIp'), value: publicIpLabel });
  }
  if (internetHealth) {
    networkTiles.push({
      key: 'internet',
      icon: Router,
      label: t('settings.system.internet'),
      value:
        internetHealth === 'ok'
          ? t('settings.system.connected')
          : internetHealth === 'problem'
            ? t('settings.system.disconnected')
            : t('settings.common.unknown'),
      tone: healthTone(internetHealth),
    });
  }
  if (bootTimeMs !== null) {
    networkTiles.push({ key: 'uptime', icon: Clock, label: t('settings.system.uptime'), value: uptimeLabel, hint: uptimeSince });
  }

  const speedFigures = [
    speedDownloadLabel ? { key: 'down', icon: ArrowDown, label: t('settings.system.download'), value: speedDownloadLabel } : null,
    speedUploadLabel ? { key: 'up', icon: ArrowUp, label: t('settings.system.upload'), value: speedUploadLabel } : null,
    speedPingMs !== null ? { key: 'ping', icon: Timer, label: t('settings.system.ping'), value: formatLatency(speedPingMs, formatNumber) } : null,
  ].filter((figure): figure is { key: string; icon: LucideIcon; label: string; value: string } => figure !== null);

  return (
    <BentoCard
      icon={Network}
      title={t('settings.system.network')}
      subtitle={t('settings.system.networkSubtitle')}
      className="sm:col-span-1 lg:col-span-3"
    >
      <div className="flex flex-1 flex-col gap-3">
        {networkTiles.length > 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {networkTiles.map(({ key, ...tile }, index) => (
              <ReadingTile key={key} {...tile} className={oddLastSpan(index, networkTiles.length, 'col-span-2')} />
            ))}
          </div>
        ) : null}

        {networkInLabel || networkOutLabel ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
              {t('settings.system.hostTraffic')}
            </p>
            <p className="flex items-center gap-3 text-sm font-semibold text-[color:var(--ui-text-primary)]">
              {networkInLabel ? (
                <span className="inline-flex items-center gap-1">
                  <ArrowDown size={13} aria-hidden="true" className="text-[color:var(--ui-text-secondary)]" />
                  <span className="sr-only">{t('settings.system.inbound')}</span>
                  {networkInLabel}
                </span>
              ) : null}
              {networkOutLabel ? (
                <span className="inline-flex items-center gap-1">
                  <ArrowUp size={13} aria-hidden="true" className="text-[color:var(--ui-text-secondary)]" />
                  <span className="sr-only">{t('settings.system.outbound')}</span>
                  {networkOutLabel}
                </span>
              ) : null}
            </p>
          </div>
        ) : null}

        {latencyPick ? (
          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">{t('settings.system.latency')}</p>
              <p className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{formatLatency(latencyPick.ms, formatNumber)}</p>
            </div>
            <div className="mt-2 h-12 min-w-0 flex-1">
              <MiniSparkline data={latencyHistory} />
            </div>
          </div>
        ) : null}

        {hasSpeedTest ? (
          <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--ui-text-secondary)]">
              <Gauge size={13} className="shrink-0" /> {t('settings.system.speedTest')}
            </p>
            <div className={`mt-2 grid gap-2 ${SPEED_GRID_COLUMNS[speedFigures.length] ?? 'grid-cols-3'}`}>
              {speedFigures.map(({ key, icon: FigureIcon, label, value }) => (
                <div key={key} className="min-w-0">
                  <p className="flex items-center gap-1 truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ui-text-secondary)]">
                    <FigureIcon size={11} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{value}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {networkTiles.length === 0 && !latencyPick && !hasSpeedTest && !networkInLabel && !networkOutLabel ? (
          <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {t('settings.system.telemetryUnavailable')}
          </p>
        ) : null}
      </div>
    </BentoCard>
  );
}
