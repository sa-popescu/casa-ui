import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n/I18nProvider';
import type { HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../types/ha';
import MonimotoAccessPage from './MonimotoAccessPage';

const mapMocks = vi.hoisted(() => ({ created: vi.fn() }));

vi.mock('maplibre-gl', () => ({
    Map: class {
        constructor() {
            mapMocks.created();
        }
        addControl() { }
        on() { }
        remove() { }
    },
    Marker: class {
        setLngLat() { return this; }
        addTo() { return this; }
    },
    NavigationControl: class { },
}));

const registry: HaEntityRegistryEntry[] = [
    { entityId: 'device_tracker.monimoto_9_location', platform: 'monimoto', deviceId: 'm9', name: 'Motorcycle' },
    {
        entityId: 'sensor.monimoto_9_last_known_location_updated',
        platform: 'monimoto',
        deviceId: 'm9',
        name: 'Last known location updated',
    },
    { entityId: 'sensor.monimoto_9_battery_percentage', platform: 'monimoto', deviceId: 'm9' },
];

function renderPage(states: HaEntityStateMap = {}, entities = registry) {
    const onRefresh = vi.fn(async () => true);
    render(
        <I18nProvider>
            <MonimotoAccessPage states={states} registry={entities} onRefresh={onRefresh} />
        </I18nProvider>,
    );
    return { onRefresh };
}

describe('MonimotoAccessPage', () => {
    beforeEach(() => {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
        mapMocks.created.mockClear();
    });

    afterEach(() => {
        cleanup();
        window.localStorage.clear();
    });

    it('shows the Home Assistant setup path when no Monimoto tracker exists', () => {
        renderPage({}, []);

        expect(screen.getByRole('heading', { name: 'Connect Monimoto to Home Assistant' })).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Open integrations' }).getAttribute('href')).toBe('/config/integrations');
    });

    it('shows the latest position and battery and lets the user refresh HA data', async () => {
        const states: HaEntityStateMap = {
            'device_tracker.monimoto_9_location': {
                state: 'not_home',
                rawAttributes: { latitude: 44.4268, longitude: 26.1025 },
            },
            'sensor.monimoto_9_last_known_location_updated': { state: new Date().toISOString() },
            'sensor.monimoto_9_battery_percentage': { state: '82' },
        };
        const { onRefresh } = renderPage(states);

        expect(screen.getByText('Motorcycle')).toBeTruthy();
        expect(screen.getByText('82%')).toBeTruthy();
        expect(screen.getByText('44.42680, 26.10250')).toBeTruthy();
        await waitFor(() => expect(mapMocks.created).toHaveBeenCalledOnce());

        fireEvent.click(screen.getByRole('button', { name: 'Refresh HA data' }));
        await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    });
});