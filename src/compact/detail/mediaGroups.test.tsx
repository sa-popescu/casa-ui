// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_FEATURE_GROUPING, MEDIA_FEATURE_PAUSE, MEDIA_FEATURE_PLAY } from '../../components/widgets/mediaCardModel';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { at, must } from '../../test/must';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { CompactDeviceSheet, type CompactDeviceCommands } from './CompactDeviceSheet';

// Speaker groups in a player's detail: offered only for players that declared
// the feature, only while music plays (or to leave a group), and only towards
// players of the same integration.

const renderIn = (locale: string, node: ReactElement) => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  return render(node, { wrapper: I18nProvider });
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

const features = MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE | MEDIA_FEATURE_GROUPING;

const player = (entityId: string): Widget => ({
  id: entityId,
  kind: 'media',
  title: '',
  entityId,
  status: '',
  isOn: true,
  layout: { i: entityId, x: 0, y: 0, w: 2, h: 1 },
});

const baseStates: HaEntityStateMap = {
  'media_player.living': {
    state: 'playing',
    supportedFeatures: features,
    mediaTitle: 'Sixteen Tons',
    rawAttributes: { friendly_name: 'Living speaker', volume_level: 0.4, group_members: ['media_player.living'] },
  },
  'media_player.kitchen': { state: 'idle', supportedFeatures: features, rawAttributes: { friendly_name: 'Kitchen speaker' } },
  'media_player.cast': { state: 'idle', supportedFeatures: features, rawAttributes: { friendly_name: 'Chromecast' } },
};

const entityRegistry = [
  { entityId: 'media_player.living', deviceId: 'device-living', platform: 'sonos', areaId: 'living' },
  { entityId: 'media_player.kitchen', deviceId: 'device-kitchen', platform: 'sonos', areaId: 'kitchen' },
  { entityId: 'media_player.cast', deviceId: 'device-cast', platform: 'cast' },
];
const deviceRegistry = [
  { id: 'device-living', name: 'Living speaker' },
  { id: 'device-kitchen', name: 'Kitchen speaker' },
  { id: 'device-cast', name: 'Chromecast' },
];
const areas = [
  { area_id: 'living', name: 'Sufragerie' },
  { area_id: 'kitchen', name: 'Bucătărie' },
];

function commands(onGroup?: CompactDeviceCommands['media']['onGroup']): CompactDeviceCommands {
  return {
    climate: { onSetpoint: vi.fn(), onPower: vi.fn(), onMode: vi.fn(), onFanMode: vi.fn(), onPreset: vi.fn(), onSwing: vi.fn() },
    light: { onPower: vi.fn(), onBrightness: vi.fn(), onColorTemp: vi.fn(), onColor: vi.fn() },
    fan: { onPower: vi.fn(), onSpeed: vi.fn(), onPreset: vi.fn(), onDirection: vi.fn(), onOscillate: vi.fn() },
    cover: { onOpen: vi.fn(), onStop: vi.fn(), onClose: vi.fn(), onPosition: vi.fn() },
    media: { onPlayPause: vi.fn(), onPrevious: vi.fn(), onNext: vi.fn(), onVolume: vi.fn(), onPower: vi.fn(), onSource: vi.fn(), onGroup },
    toggleSwitch: vi.fn(),
    toggleRelated: vi.fn(),
  };
}

function renderSheet(locale: string, entityId: string, states: HaEntityStateMap, onGroup = vi.fn(async () => true)) {
  renderIn(
    locale,
    <CompactDeviceSheet
      widget={player(entityId)}
      states={states}
      entityRegistry={entityRegistry}
      deviceRegistry={deviceRegistry}
      areas={areas}
      commands={commands(onGroup)}
      onClose={vi.fn()}
    />,
  );
  return onGroup;
}

describe('speaker groups in the player detail', () => {
  it('moves the music to another room or adds that room, in informal Romanian', () => {
    const onGroup = renderSheet('ro', 'media_player.living', baseStates);

    const section = screen.getByRole('list', { name: 'Alte camere' });
    const rows = within(section).getAllByRole('listitem');
    // The Chromecast is another integration: Home Assistant would refuse it.
    expect(rows).toHaveLength(1);
    const row = at(rows, 0);
    expect(row.textContent).toContain('Kitchen speaker');
    expect(row.textContent).toContain('Bucătărie');

    fireEvent.click(within(row).getByRole('button', { name: 'Mută muzica pe Kitchen speaker' }));
    expect(onGroup).toHaveBeenLastCalledWith({ kind: 'move', source: 'media_player.living', target: 'media_player.kitchen' });
    expect(within(row).getByRole('button', { name: 'Mută muzica pe Kitchen speaker' }).textContent).toBe('Mută aici');
    expect(within(row).getByRole('button', { name: 'Redă și pe Kitchen speaker' }).textContent).toBe('Adaugă camera');
  });

  it('adds a room without stopping this one', () => {
    const onGroup = renderSheet('en', 'media_player.living', baseStates);
    fireEvent.click(screen.getByRole('button', { name: 'Play on Kitchen speaker too' }));
    expect(onGroup).toHaveBeenLastCalledWith({ kind: 'add', source: 'media_player.living', target: 'media_player.kitchen' });
    expect(screen.queryByRole('button', { name: 'Remove from group' })).toBeNull();
  });

  it('lets a grouped player leave its group and says who it plays with', () => {
    const members = ['media_player.living', 'media_player.kitchen'];
    const onGroup = renderSheet('en', 'media_player.kitchen', {
      ...baseStates,
      'media_player.living': { ...must(baseStates['media_player.living'], 'media_player.living'), rawAttributes: { friendly_name: 'Living speaker', group_members: members } },
      'media_player.kitchen': { state: 'playing', supportedFeatures: features, rawAttributes: { friendly_name: 'Kitchen speaker', group_members: members } },
    });

    expect(screen.getByText('Grouped with Living speaker')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from group' }));
    expect(onGroup).toHaveBeenLastCalledWith({ kind: 'leave', source: 'media_player.kitchen' });
  });

  it('offers nothing while the player is idle and not grouped', () => {
    renderSheet('en', 'media_player.kitchen', baseStates);
    expect(screen.queryByText('Other rooms')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move the music/ })).toBeNull();
  });

  it('offers nothing to a player that never declared grouping', () => {
    renderSheet('en', 'media_player.living', {
      ...baseStates,
      'media_player.living': { ...must(baseStates['media_player.living'], 'media_player.living'), supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE },
    });
    expect(screen.queryByText('Other rooms')).toBeNull();
  });
});
