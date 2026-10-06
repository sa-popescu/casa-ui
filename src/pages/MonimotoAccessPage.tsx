import { useEffect, useRef, useState } from 'react';
import { BatteryMedium, Clock3, MapPin, RefreshCw } from 'lucide-react';
import type { HaEntityStateMap } from '../types/ha';
import type { HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import { useI18n } from '../i18n/I18nProvider';
import {
    monimotoLocationFreshness,
    resolveMonimotoAccessTrackers,
    type MonimotoAccessTracker,
} from './monimotoAccessModel';

type MonimotoAccessPageProps = {
    states: HaEntityStateMap;
    registry: HaEntityRegistryEntry[];
    onRefresh: () => Promise<unknown>;
};

function formatLocationTime(timestamp: number | null) {
    if (timestamp === null) return null;
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
}

function MonimotoLocationMap({ tracker, label, mapErrorLabel }: {
    tracker: MonimotoAccessTracker;
    label: string;
    mapErrorLabel: string;
}) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [mapUnavailable, setMapUnavailable] = useState(false);

    useEffect(() => {
        if (tracker.latitude === null || tracker.longitude === null) return undefined;

        let cancelled = false;
        let map: import('maplibre-gl').Map | null = null;

        void import('maplibre-gl')
            .then(({ Map: MapLibreMap, Marker, NavigationControl }) => {
                if (cancelled || !containerRef.current) return;
                map = new MapLibreMap({
                    container: containerRef.current,
                    center: [tracker.longitude!, tracker.latitude!],
                    zoom: 15,
                    style: {
                        version: 8,
                        sources: {
                            openstreetmap: {
                                type: 'raster',
                                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                                tileSize: 256,
                                attribution: '&copy; OpenStreetMap contributors',
                            },
                        },
                        layers: [{ id: 'openstreetmap', type: 'raster', source: 'openstreetmap' }],
                    },
                });
                map.addControl(new NavigationControl(), 'top-right');
                new Marker({ color: '#d24b3e' })
                    .setLngLat([tracker.longitude!, tracker.latitude!])
                    .addTo(map);
                map.on('error', () => setMapUnavailable(true));
            })
            .catch(() => {
                if (!cancelled) setMapUnavailable(true);
            });

        return () => {
            cancelled = true;
            map?.remove();
        };
    }, [tracker.entityId, tracker.latitude, tracker.longitude]);

    return (
        <div className="relative h-[min(62vh,620px)] min-h-80 overflow-hidden rounded-xl border border-(--ui-border) bg-(--ui-fill-secondary)">
            <div ref={containerRef} className="absolute inset-0" role="img" aria-label={`${tracker.name}: ${label}`} />
            {mapUnavailable ? (
                <p role="status" className="absolute inset-x-3 bottom-3 rounded-md bg-(--ui-surface)/95 px-3 py-2 text-xs text-(--ui-text-secondary) shadow-sm">
                    {mapErrorLabel}
                </p>
            ) : null}
        </div>
    );
}

export function MonimotoAccessPage({ states, registry, onRefresh }: MonimotoAccessPageProps) {
    const { t } = useI18n();
    const trackers = resolveMonimotoAccessTrackers(states, registry);
    const [selectedEntityId, setSelectedEntityId] = useState('');
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [refreshFailed, setRefreshFailed] = useState(false);
    const [clock, setClock] = useState(() => Date.now());

    useEffect(() => {
        if (!trackers.some((tracker) => tracker.entityId === selectedEntityId)) {
            setSelectedEntityId(trackers[0]?.entityId ?? '');
        }
    }, [selectedEntityId, trackers]);

    useEffect(() => {
        const intervalId = window.setInterval(() => setClock(Date.now()), 60_000);
        return () => window.clearInterval(intervalId);
    }, []);

    const selectedTracker = trackers.find((tracker) => tracker.entityId === selectedEntityId) ?? trackers[0];
    const freshness = selectedTracker ? monimotoLocationFreshness(selectedTracker.locationUpdatedAt, clock) : 'unknown';
    const formattedTime = selectedTracker ? formatLocationTime(selectedTracker.locationUpdatedAt) : null;
    const mapStatusLabel =
        freshness === 'recent'
            ? t('monimoto.location.updated')
            : freshness === 'stale'
                ? t('monimoto.location.stale')
                : t('monimoto.location.unknown');

    const refreshLocation = async () => {
        setIsRefreshing(true);
        setRefreshFailed(false);
        try {
            await onRefresh();
        } catch {
            setRefreshFailed(true);
        } finally {
            setIsRefreshing(false);
        }
    };

    return (
        <section className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-4 p-4 sm:p-6">
            <header className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-semibold text-(--ui-text-primary)">{t('monimoto.page.title')}</h1>
                    <p className="mt-1 text-sm text-(--ui-text-secondary)">{t('monimoto.page.description')}</p>
                </div>
                {trackers.length > 1 ? (
                    <label className="flex min-w-56 flex-col gap-1 text-xs text-(--ui-text-secondary)">
                        {t('monimoto.tracker.select')}
                        <select
                            value={selectedTracker?.entityId ?? ''}
                            onChange={(event) => setSelectedEntityId(event.target.value)}
                            className="h-10 rounded-lg border border-(--ui-border) bg-(--ui-surface) px-3 text-sm text-(--ui-text-primary)"
                        >
                            {trackers.map((tracker) => (
                                <option key={tracker.entityId} value={tracker.entityId}>{tracker.name}</option>
                            ))}
                        </select>
                    </label>
                ) : null}
            </header>

            {trackers.length === 0 ? (
                <div className="flex min-h-64 flex-col items-start justify-center gap-3 rounded-xl border border-(--ui-border) bg-(--ui-surface) p-6">
                    <MapPin size={22} className="text-(--ui-text-secondary)" />
                    <h2 className="text-base font-semibold text-(--ui-text-primary)">{t('monimoto.setup.title')}</h2>
                    <p className="max-w-xl text-sm leading-6 text-(--ui-text-secondary)">{t('monimoto.setup.description')}</p>
                    <a
                        href="/config/integrations"
                        target="_top"
                        rel="noreferrer"
                        className="inline-flex min-h-10 items-center rounded-lg border border-(--ui-border) px-4 text-sm font-medium text-(--ui-text-primary) transition-colors hover:bg-(--ui-fill-tertiary)"
                    >
                        {t('monimoto.setup.open')}
                    </a>
                </div>
            ) : selectedTracker ? (
                <div className="grid min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
                    {selectedTracker.latitude !== null && selectedTracker.longitude !== null ? (
                        <MonimotoLocationMap
                            tracker={selectedTracker}
                            label={mapStatusLabel}
                            mapErrorLabel={t('monimoto.map.unavailable')}
                        />
                    ) : (
                        <div className="flex min-h-80 items-center justify-center rounded-xl border border-(--ui-border) bg-(--ui-fill-secondary) p-6 text-center text-sm text-(--ui-text-secondary)">
                            {t('monimoto.location.missing')}
                        </div>
                    )}

                    <aside className="flex flex-col gap-3">
                        <div className="rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4">
                            <p className="text-sm font-semibold text-(--ui-text-primary)">{selectedTracker.name}</p>
                            <p className="mt-2 text-xs text-(--ui-text-secondary)">{mapStatusLabel}</p>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                            <div className="rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4">
                                <div className="flex items-center gap-2 text-xs text-(--ui-text-secondary)">
                                    <Clock3 size={15} /> {t('monimoto.location.lastUpdate')}
                                </div>
                                <p className="mt-2 text-sm font-medium text-(--ui-text-primary)">{formattedTime ?? '—'}</p>
                            </div>

                            <div className="rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4">
                                <div className="flex items-center gap-2 text-xs text-(--ui-text-secondary)">
                                    <BatteryMedium size={15} /> {t('monimoto.location.battery')}
                                </div>
                                <p className="mt-2 text-sm font-medium text-(--ui-text-primary)">
                                    {selectedTracker.batteryPercent === null ? '—' : `${selectedTracker.batteryPercent}%`}
                                </p>
                            </div>

                            <div className="rounded-xl border border-(--ui-border) bg-(--ui-surface) p-4 sm:col-span-2 xl:col-span-1">
                                <div className="flex items-center gap-2 text-xs text-(--ui-text-secondary)">
                                    <MapPin size={15} /> {t('monimoto.location.coordinates')}
                                </div>
                                <p className="mt-2 break-all font-mono text-xs text-(--ui-text-primary)">
                                    {selectedTracker.latitude === null || selectedTracker.longitude === null
                                        ? '—'
                                        : `${selectedTracker.latitude.toFixed(5)}, ${selectedTracker.longitude.toFixed(5)}`}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => void refreshLocation()}
                            disabled={isRefreshing}
                            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-(--ui-border) px-4 text-sm font-medium text-(--ui-text-primary) transition-colors hover:bg-(--ui-fill-tertiary) disabled:cursor-wait disabled:opacity-60"
                        >
                            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
                            {isRefreshing ? t('monimoto.location.refreshing') : t('monimoto.location.refresh')}
                        </button>
                        {refreshFailed ? <p role="status" className="text-xs text-rose-600">{t('monimoto.location.refreshFailed')}</p> : null}
                    </aside>
                </div>
            ) : null}
        </section>
    );
}

export default MonimotoAccessPage;