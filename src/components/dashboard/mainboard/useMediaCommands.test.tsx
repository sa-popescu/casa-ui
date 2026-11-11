import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useMediaCommands, type HaCoordinatedCommandArgs } from './useMediaCommands';
import { MEDIA_COMMAND_TTL_MS } from './mainBoardMediaModel';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import { at } from '../../../test/must';

const mediaWidget = {
  id: 'media-card',
  kind: 'media',
  entityId: 'media_player.test',
  isOn: false,
  status: 'idle',
  layout: { i: 'media-card', x: 0, y: 0, w: 2, h: 1 },
} as Widget;

function createHarness({
  haStatesForUi = {},
  ...overrides
}: { haStatesForUi?: HaEntityStateMap; [key: string]: unknown } = {}) {
  const runHaCoordinatedCommand = vi.fn(async (_args: HaCoordinatedCommandArgs) => true);

  const props = {
    activeWidget: mediaWidget,
    isHaConnected: true,
    store: { getEntity: (entityId: string) => haStatesForUi[entityId] },
    runHaCoordinatedCommand,
    ...overrides,
  };

  const hook = renderHook(() => useMediaCommands(props));
  return { ...hook, props, runHaCoordinatedCommand };
}

describe('useMediaCommands', () => {
  it('turns the device on when it is off/standby, or play/pauses otherwise', () => {
    const context = createHarness({
      haStatesForUi: { 'media_player.test': { state: 'off' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleMediaPlayback(mediaWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'media-playback', domain: 'media_player', service: 'turn_on', timeoutMs: MEDIA_COMMAND_TTL_MS }),
    );
  });

  it('play/pauses toward the opposite state when already on', () => {
    const context = createHarness({
      haStatesForUi: { 'media_player.test': { state: 'playing' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleMediaPlayback(mediaWidget);
    });

    const request = at(context.runHaCoordinatedCommand.mock.calls, 0)[0];
    expect(request).toMatchObject({ service: 'media_play_pause' });
    expect(request.confirm?.({ state: 'paused' })).toBe(true);
    expect(request.confirm?.({ state: 'playing' })).toBe(false);
  });

  it('does nothing while Home Assistant is unreachable: there is no stand-in player', () => {
    const context = createHarness({ isHaConnected: false });

    act(() => {
      context.result.current.toggleMediaPlayback(mediaWidget);
      context.result.current.setMediaVolume(150);
      context.result.current.toggleMediaMute();
    });

    expect(context.runHaCoordinatedCommand).not.toHaveBeenCalled();
  });

  it('does nothing without a media card', () => {
    const context = createHarness({ activeWidget: undefined });

    act(() => {
      context.result.current.toggleMediaPlayback();
      context.result.current.toggleMediaPower();
    });

    expect(context.runHaCoordinatedCommand).not.toHaveBeenCalled();
  });

  it('dispatches a coordinated volume_set within tolerance', () => {
    const context = createHarness({
      haStatesForUi: { 'media_player.test': { state: 'playing' } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.setMediaVolume(42.4);
    });

    const request = at(context.runHaCoordinatedCommand.mock.calls, 0)[0];
    expect(request).toMatchObject({
      key: 'media-volume',
      domain: 'media_player',
      service: 'volume_set',
      payload: { volume_level: 0.42 },
    });
    expect(request.confirm?.({ state: 'playing', volumeLevel: 42.6 })).toBe(true);
    expect(request.confirm?.({ state: 'playing', volumeLevel: 50 })).toBe(false);
  });

  it('mutes from the state the player reported, not a stand-in', () => {
    const context = createHarness({
      haStatesForUi: { 'media_player.test': { state: 'playing', mediaMuted: true } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleMediaMute();
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'volume_mute', payload: { is_volume_muted: false } }),
    );
  });

  it('unmutes a player that only reports the mute as a raw attribute', () => {
    const context = createHarness({
      haStatesForUi: {
        'media_player.test': { state: 'playing', rawAttributes: { is_volume_muted: true } },
      } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleMediaMute();
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'volume_mute', payload: { is_volume_muted: false } }),
    );
  });

  it('turns shuffle off for a player whose shuffle is known only as a typed field', () => {
    const context = createHarness({
      haStatesForUi: { 'media_player.test': { state: 'playing', shuffleEnabled: true } } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.toggleMediaShuffle(mediaWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'shuffle_set', payload: { shuffle: false } }),
    );
  });

  it('cycles repeat mode off -> all -> one using the live attribute first', () => {
    const context = createHarness({
      haStatesForUi: {
        'media_player.test': { state: 'playing', rawAttributes: { repeat: 'all' } },
      } as HaEntityStateMap,
    });

    act(() => {
      context.result.current.cycleMediaRepeatMode(mediaWidget);
    });

    expect(context.runHaCoordinatedCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'repeat_set', payload: { repeat: 'one' } }),
    );
  });
});
