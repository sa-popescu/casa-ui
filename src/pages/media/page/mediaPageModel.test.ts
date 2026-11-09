import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../../../types/ha';
import { musicEntityOf } from '../music/musicEntity';
import { buildMediaSurfaceModel } from '../surface/mediaSurfaceModel';
import { groupOf, hasMediaPlayback, resolveMoveSource, selectShownPlayer } from './mediaPageModel';

/**
 * The page's own choices, on players built the way the page builds them: the
 * one it shows in large, and the music it offers to bring to that player.
 */

const player = (state: string, name: string) => ({ state, rawAttributes: { friendly_name: name } });

const playersOf = (states: HaEntityStateMap) => buildMediaSurfaceModel({ states, nowMs: 0 });

const shownName = (states: HaEntityStateMap, ids: { picked?: string; choice?: string; thisDevicePlayer?: string }) =>
  selectShownPlayer(playersOf(states).players, {
    picked: ids.picked ?? null,
    choice: ids.choice ?? null,
    thisDevicePlayer: ids.thisDevicePlayer ?? null,
  })?.name;

describe('the playback clock', () => {
  it('runs only while a media player plays', () => {
    expect(hasMediaPlayback({ 'media_player.living': { state: 'playing' } })).toBe(true);
    expect(hasMediaPlayback({ 'media_player.living': { state: 'paused' }, 'media_player.kitchen': { state: 'idle' } })).toBe(false);
    // Only media players count, whatever another entity reports.
    expect(hasMediaPlayback({ 'sensor.living': { state: 'playing' } })).toBe(false);
  });
});

describe('the player shown in large', () => {
  const states = {
    'media_player.living': player('playing', 'Living'),
    'media_player.kitchen': player('idle', 'Kitchen'),
    'media_player.office': player('idle', 'Office'),
  };

  it('is the one tapped on this visit, whatever plays elsewhere', () => {
    expect(shownName(states, { picked: 'media_player.kitchen', choice: 'media_player.office' })).toBe('Kitchen');
  });

  it('is whatever plays when the remembered one rests', () => {
    expect(shownName(states, { choice: 'media_player.office' })).toBe('Living');
  });

  it('is the remembered one while it plays, then this device while it plays', () => {
    // Kitchen comes first among the players that play, by name.
    const twoPlaying = { ...states, 'media_player.kitchen': player('playing', 'Kitchen') };
    expect(shownName(twoPlaying, {})).toBe('Kitchen');
    expect(shownName(twoPlaying, { choice: 'media_player.living' })).toBe('Living');
    expect(shownName(twoPlaying, { thisDevicePlayer: 'media_player.living' })).toBe('Living');
    expect(shownName(twoPlaying, { choice: 'media_player.kitchen', thisDevicePlayer: 'media_player.living' })).toBe('Kitchen');
  });

  it('is the remembered one at rest, then this device, then the first player, when nothing plays', () => {
    const resting = { ...states, 'media_player.living': player('idle', 'Living') };
    expect(shownName(resting, { choice: 'media_player.office', thisDevicePlayer: 'media_player.living' })).toBe('Office');
    expect(shownName(resting, { thisDevicePlayer: 'media_player.office' })).toBe('Office');
    expect(shownName(resting, {})).toBe('Kitchen');
  });

  it('finds a player by any of its entities, and nothing for no entity', () => {
    const { players } = playersOf(states);
    expect(groupOf(players, 'media_player.office')?.name).toBe('Office');
    expect(groupOf(players, null)).toBeUndefined();
    expect(groupOf(players, 'media_player.attic')).toBeUndefined();
  });
});

describe('the music offered to come to the player shown', () => {
  const states = {
    'media_player.living': player('playing', 'Living'),
    'media_player.kitchen': player('idle', 'Kitchen'),
    'media_player.tv': player('playing', 'TV'),
  };
  const musicPlayers = [
    { entityId: 'media_player.living', name: 'Living' },
    { entityId: 'media_player.kitchen', name: 'Kitchen' },
  ];
  const model = playersOf(states);
  const kitchen = groupOf(model.players, 'media_player.kitchen');
  const living = groupOf(model.players, 'media_player.living');

  it('is what plays on another Music Assistant player, when the one shown is one too and rests', () => {
    const source = resolveMoveSource({ selected: kitchen, activeGroups: model.activeGroups, musicPlayers, showsRadio: false });
    expect(source?.name).toBe('Living');
    expect(musicEntityOf(source, musicPlayers)).toBe('media_player.living');
  });

  it('is nothing while the radio leads, while the player shown plays, or for a player Music Assistant does not know', () => {
    expect(resolveMoveSource({ selected: kitchen, activeGroups: model.activeGroups, musicPlayers, showsRadio: true })).toBeUndefined();
    expect(resolveMoveSource({ selected: living, activeGroups: model.activeGroups, musicPlayers, showsRadio: false })).toBeUndefined();
    expect(resolveMoveSource({ selected: kitchen, activeGroups: model.activeGroups, musicPlayers: [], showsRadio: false })).toBeUndefined();
  });

  it('names no Music Assistant entity for a card it does not list', () => {
    expect(musicEntityOf(groupOf(model.players, 'media_player.tv'), musicPlayers)).toBeNull();
    expect(musicEntityOf(undefined, musicPlayers)).toBeNull();
  });
});
