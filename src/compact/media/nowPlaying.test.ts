import { describe, expect, it } from 'vitest';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import {
  describeNowPlaying,
  isMusicPlaying,
  nowPlayingToggleService,
  pickNowPlaying,
  selectMusicPlayers,
} from './nowPlaying';

function player(state: string, attributes: Record<string, unknown> = {}): HaEntityState {
  return { state, rawAttributes: attributes };
}

const music = (state: string, extra: Record<string, unknown> = {}) =>
  player(state, { media_title: 'Song', mass_player_type: 'player', ...extra });

describe('what counts as music playing', () => {
  it('takes a player with a title and leaves televisions and screens alone', () => {
    expect(isMusicPlaying(music('playing'))).toBe(true);
    expect(isMusicPlaying(music('paused'))).toBe(false);
    // A television in an app has no title; with one it is still a television.
    expect(isMusicPlaying(player('playing', { app_id: 'com.netflix.ninja' }))).toBe(false);
    expect(isMusicPlaying(player('playing', { media_title: 'Film', device_class: 'tv' }))).toBe(false);
    expect(isMusicPlaying(player('playing', { media_title: 'Episode 3', media_content_type: 'tvshow' }))).toBe(false);
    expect(isMusicPlaying(undefined)).toBe(false);
  });

  it('selects only media players that play or pause music', () => {
    const states: HaEntityStateMap = {
      'media_player.kitchen': music('playing'),
      'media_player.bedroom': music('paused'),
      'media_player.hall': music('idle'),
      'media_player.tv': player('playing', { app_id: 'com.netflix.ninja' }),
      'light.kitchen': player('on', { media_title: 'not a player' }),
    };
    expect(Object.keys(selectMusicPlayers(states)).sort()).toEqual(['media_player.bedroom', 'media_player.kitchen']);
  });
});

describe('the player to show', () => {
  const states: HaEntityStateMap = {
    'media_player.this_tablet': music('playing'),
    'media_player.kitchen': music('playing'),
    'media_player.cast': player('playing', { media_title: 'Song' }),
    'media_player.bedroom': music('paused'),
  };

  it('shows this device first, then any other music player in the house', () => {
    expect(pickNowPlaying(states, { preferred: ['media_player.this_tablet'], scope: 'house' })).toBe('media_player.this_tablet');
    // A Music Assistant player comes before the device it plays through.
    expect(pickNowPlaying(states, { preferred: [], scope: 'house' })).toBe('media_player.kitchen');
    expect(pickNowPlaying({ 'media_player.cast': states['media_player.cast']! }, { preferred: [], scope: 'house' })).toBe(
      'media_player.cast',
    );
  });

  it('looks no further than this device when asked to', () => {
    const quiet = { ...states, 'media_player.this_tablet': music('idle') };
    expect(pickNowPlaying(quiet, { preferred: ['media_player.this_tablet'], scope: 'device' })).toBeNull();
    expect(pickNowPlaying(quiet, { preferred: ['media_player.this_tablet'], scope: 'house' })).toBe('media_player.kitchen');
  });

  it('keeps the player it showed while that one is paused, and lets it go once it stops', () => {
    const paused = { 'media_player.bedroom': music('paused') };
    expect(pickNowPlaying(paused, { preferred: [], scope: 'house' })).toBeNull();
    expect(pickNowPlaying(paused, { preferred: [], scope: 'house', kept: 'media_player.bedroom' })).toBe('media_player.bedroom');
    expect(pickNowPlaying(paused, { preferred: [], scope: 'device', kept: 'media_player.bedroom' })).toBeNull();
    const stopped = { 'media_player.bedroom': music('idle') };
    expect(pickNowPlaying(stopped, { preferred: [], scope: 'house', kept: 'media_player.bedroom' })).toBeNull();
  });
});

describe('what the player says and takes', () => {
  it('reads the title, the artist, the volume and what the player can do', () => {
    const view = describeNowPlaying(
      'media_player.kitchen',
      music('playing', {
        friendly_name: 'Kitchen',
        media_artist: 'Artist',
        entity_picture: '/api/media_player_proxy/media_player.kitchen?token=abc',
        volume_level: 0.4,
        supported_features: 1 | 16 | 32,
      }),
    );
    expect(view).toMatchObject({
      title: 'Song',
      artist: 'Artist',
      name: 'Kitchen',
      playing: true,
      volume: 0.4,
      canPause: true,
      canPrevious: true,
      canNext: true,
    });
    expect(view.picture).toContain('media_player_proxy');
  });

  it('pauses a player that can, stops one that cannot, and plays a paused one', () => {
    expect(nowPlayingToggleService({ playing: true, canPause: true })).toBe('media_pause');
    expect(nowPlayingToggleService({ playing: true, canPause: false })).toBe('media_stop');
    expect(nowPlayingToggleService({ playing: false, canPause: true })).toBe('media_play');
  });
});
