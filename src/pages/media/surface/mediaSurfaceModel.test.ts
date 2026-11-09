import { describe, expect, it } from 'vitest';
import {
  MEDIA_FEATURE_GROUPING,
  MEDIA_FEATURE_NEXT_TRACK,
  MEDIA_FEATURE_PAUSE,
  MEDIA_FEATURE_PLAY,
  MEDIA_FEATURE_SELECT_SOURCE,
  MEDIA_FEATURE_VOLUME_SET,
} from '../../../components/widgets/mediaCardModel';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { resolveMediaDeduplicationKeys } from './mediaDeduplication';
import { resolveMediaGroupingOptions } from './mediaGroupingOptions';
import { buildMediaSurfaceModel } from './mediaSurfaceModel';
import { at } from '../../../test/must';

/**
 * This home reaches one Sony Bravia through `braviatv` and through
 * `androidtv_remote`, which Home Assistant files as two devices sharing one
 * MAC address, and a second Bravia through `cast` alone. Getting the fold
 * wrong is invisible on screen: either one television appears three times, or
 * two different televisions collapse into a card that controls only one.
 */

const entity = (
  entityId: string,
  deviceId: string | undefined,
  platform: string,
  areaId?: string,
): HaEntityRegistryEntry => ({ entityId, deviceId, platform, areaId });

const device = (
  id: string,
  name: string,
  connections?: Array<[string, string]>,
  areaId?: string,
): HaDeviceRegistryEntry => ({ id, name, connections, areaId });

describe('media deduplication', () => {
  it('folds entities that carry the same device id', () => {
    const decisions = resolveMediaDeduplicationKeys(
      ['media_player.bravia', 'media_player.bravia_remote'],
      [
        entity('media_player.bravia', 'device-bravia', 'braviatv'),
        entity('media_player.bravia_remote', 'device-bravia', 'androidtv_remote'),
      ],
      [device('device-bravia', 'Bravia')],
    );

    expect(new Set(decisions.map((decision) => decision.key)).size).toBe(1);
    expect(decisions.every((decision) => decision.evidence === 'device')).toBe(true);
  });

  it('folds separate devices that share a hardware connection tuple', () => {
    const decisions = resolveMediaDeduplicationKeys(
      ['media_player.bravia', 'media_player.bravia_android'],
      [
        entity('media_player.bravia', 'device-a', 'braviatv'),
        entity('media_player.bravia_android', 'device-b', 'androidtv_remote'),
      ],
      [
        device('device-a', 'Bravia', [['mac', 'AC:9B:0A:11:22:33']]),
        device('device-b', 'Bravia Android', [['mac', 'ac:9b:0a:11:22:33']]),
      ],
    );

    expect(new Set(decisions.map((decision) => decision.key)).size).toBe(1);
    expect(decisions.some((decision) => decision.evidence === 'connection')).toBe(true);
  });

  it('keeps separate cards when only the name and the area match', () => {
    const decisions = resolveMediaDeduplicationKeys(
      ['media_player.living_tv', 'media_player.living_tv_2'],
      [
        entity('media_player.living_tv', 'device-a', 'cast', 'sufragerie'),
        entity('media_player.living_tv_2', 'device-b', 'dlna_dmr', 'sufragerie'),
      ],
      [
        device('device-a', 'Living Room TV', undefined, 'sufragerie'),
        device('device-b', 'Living Room TV', undefined, 'sufragerie'),
      ],
    );

    expect(new Set(decisions.map((decision) => decision.key)).size).toBe(2);
  });

  it('gives an entity with no device its own card', () => {
    const decision = at(resolveMediaDeduplicationKeys(
      ['media_player.spotify'],
      [entity('media_player.spotify', undefined, 'spotify')],
      [],
    ), 0);

    expect(decision.key).toBe('entity:media_player.spotify');
    expect(decision.evidence).toBe('unlinked');
  });

  it('ignores connection values too short to be a real hardware address', () => {
    const decisions = resolveMediaDeduplicationKeys(
      ['media_player.a', 'media_player.b'],
      [entity('media_player.a', 'device-a', 'cast'), entity('media_player.b', 'device-b', 'cast')],
      [device('device-a', 'A', [['ip', '0']]), device('device-b', 'B', [['ip', '0']])],
    );

    expect(new Set(decisions.map((decision) => decision.key)).size).toBe(2);
  });

  it('resolves the same identity whatever order the registry arrives in', () => {
    const devices = [
      device('device-c', 'C', [['mac', 'aa:bb:cc:dd:ee:ff']]),
      device('device-a', 'A', [['mac', 'aa:bb:cc:dd:ee:ff']]),
      device('device-b', 'B', [['mac', 'aa:bb:cc:dd:ee:ff']]),
    ];
    const entities = [
      entity('media_player.a', 'device-a', 'cast'),
      entity('media_player.b', 'device-b', 'braviatv'),
      entity('media_player.c', 'device-c', 'androidtv_remote'),
    ];
    const ids = ['media_player.a', 'media_player.b', 'media_player.c'];

    const forward = resolveMediaDeduplicationKeys(ids, entities, devices);
    const reversed = resolveMediaDeduplicationKeys(ids, [...entities].reverse(), [...devices].reverse());

    expect(forward).toEqual(reversed);
    expect(new Set(forward.map((decision) => decision.key)).size).toBe(1);
  });
});

describe('media surface model', () => {
  const states: HaEntityStateMap = {
    'media_player.bravia': {
      state: 'playing',
      supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE | MEDIA_FEATURE_SELECT_SOURCE,
      rawAttributes: { source_list: ['HDMI 1', 'Netflix'], source: 'HDMI 1' },
      mediaTitle: 'Dune',
    },
    'media_player.bravia_remote': {
      state: 'on',
      supportedFeatures: MEDIA_FEATURE_NEXT_TRACK | MEDIA_FEATURE_VOLUME_SET,
      volumeLevel: 24,
    },
    'media_player.kitchen_speaker': {
      state: 'idle',
      supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_GROUPING,
      rawAttributes: {},
    },
    'media_player.spotify': {
      state: 'off',
      rawAttributes: {},
    },
  };

  const entityRegistry = [
    entity('media_player.bravia', 'device-bravia', 'braviatv', 'sufragerie'),
    entity('media_player.bravia_remote', 'device-bravia', 'androidtv_remote'),
    entity('media_player.kitchen_speaker', 'device-speaker', 'cast', 'bucatarie'),
    entity('media_player.spotify', undefined, 'spotify'),
  ];

  const deviceRegistry = [
    device('device-bravia', 'Bravia KD-55', undefined, 'sufragerie'),
    device('device-speaker', 'Kitchen speaker', undefined, 'bucatarie'),
  ];

  const areas = [
    { area_id: 'sufragerie', name: 'Sufragerie' },
    { area_id: 'bucatarie', name: 'Bucătărie' },
  ];

  const model = buildMediaSurfaceModel({ states, entityRegistry, deviceRegistry, areas });

  it('counts every player but draws one card per physical device', () => {
    expect(model.playerCount).toBe(4);
    expect(model.cardCount).toBe(3);
  });

  it('leads with what is playing and leaves idle players out of the headline', () => {
    expect(at(model.groups, 0).primary.entityId).toBe('media_player.bravia');
    expect(model.activeGroups.map((group) => group.id)).toEqual([at(model.groups, 0).id]);
  });

  it('merges the capabilities of a folded card and routes each command to the entity that has it', () => {
    const television = at(model.groups, 0);

    expect(television.entityIds).toEqual(['media_player.bravia', 'media_player.bravia_remote']);
    expect(television.capabilities.canSelectSource).toBe(true);
    expect(television.capabilities.canNextTrack).toBe(true);
    expect(television.capabilities.canSetVolume).toBe(true);

    expect(television.targets.playback).toBe('media_player.bravia');
    expect(television.targets.source).toBe('media_player.bravia');
    expect(television.targets.next).toBe('media_player.bravia_remote');
    expect(television.targets.volume).toBe('media_player.bravia_remote');
  });

  it('names a folded card after the device rather than after one of its entities', () => {
    expect(at(model.groups, 0).name).toBe('Bravia KD-55');
    expect(at(model.groups, 0).mergeEvidence).toBe('device');
    expect(at(model.groups, 0).integrations).toEqual(['androidtv_remote', 'braviatv']);
  });

  it('offers grouping only where the feature bit was declared', () => {
    const television = model.groups.find((group) => group.name === 'Bravia KD-55');
    const speaker = model.groups.find((group) => group.name === 'Kitchen speaker');
    const spotify = model.groups.find((group) => group.id === 'entity:media_player.spotify');

    expect(speaker?.targets.grouping).toBe('media_player.kitchen_speaker');
    expect(television?.targets.grouping).toBeUndefined();
    // Spotify publishes no feature mask at all. The card model infers most
    // controls in that case, but grouping must never be inferred.
    expect(spotify?.capabilities.canGroup).toBe(true);
    expect(spotify?.targets.grouping).toBeUndefined();
  });

  it('offers no speaker groups to a player that never declared the feature', () => {
    expect(resolveMediaGroupingOptions(model, 'media_player.bravia')).toBeNull();
    expect(resolveMediaGroupingOptions(model, 'media_player.bravia_remote')).toBeNull();
    expect(resolveMediaGroupingOptions(model, 'media_player.spotify')).toBeNull();
  });

  it('groups by area, with the players that have none last', () => {
    expect(model.areaSections.map((section) => section.areaName)).toEqual(['Bucătărie', null]);
    expect(model.areaSections.at(-1)?.groups.map((group) => group.id)).toEqual([
      'entity:media_player.spotify',
    ]);
  });

  it('shows a playing player once: under "Now playing", not again in its room', () => {
    const inRooms = model.areaSections.flatMap((section) => section.groups.map((group) => group.id));
    const playing = model.activeGroups.map((group) => group.id);

    expect(playing).toEqual(['device:device-bravia']);
    expect(inRooms).not.toContain('device:device-bravia');
    // Every card that answers is drawn exactly once.
    expect([...playing, ...inRooms].sort()).toEqual(
      model.groups.filter((group) => !model.offlineGroups.includes(group)).map((group) => group.id).sort(),
    );
  });

  it('inherits the area from the entity that has one when its twin does not', () => {
    expect(at(model.groups, 0).areaId).toBe('sufragerie');
    expect(at(model.groups, 0).areaName).toBe('Sufragerie');
  });

  it('reports an empty home rather than inventing a player', () => {
    const empty = buildMediaSurfaceModel({ states: { 'light.hall': { state: 'on' } } });
    expect(empty.hasAnyPlayer).toBe(false);
    expect(empty.groups).toEqual([]);
    expect(empty.areaSections).toEqual([]);
  });
});

describe('what plays first', () => {
  it('shows the player, not the streaming account that repeats it', () => {
    const playing = { state: 'playing', supportedFeatures: MEDIA_FEATURE_PLAY, rawAttributes: { media_title: 'Song' } };
    const model = buildMediaSurfaceModel({
      states: {
        'media_player.living_room_tv': { ...playing, rawAttributes: { ...playing.rawAttributes, friendly_name: 'Living Room TV' } },
        'media_player.spotify_ana': { ...playing, rawAttributes: { ...playing.rawAttributes, friendly_name: 'A Spotify account' } },
      },
      entityRegistry: [
        entity('media_player.living_room_tv', 'device-tv', 'music_assistant'),
        entity('media_player.spotify_ana', 'device-spotify', 'spotify'),
      ],
      deviceRegistry: [device('device-tv', 'Living Room TV'), device('device-spotify', 'A Spotify account')],
      areas: [],
    });
    // The account repeats the player's track: only the player is "now playing".
    expect(model.activeGroups.map((group) => group.name)).toEqual(['Living Room TV']);
  });
});

describe('one speaker, one card', () => {
  const playing = (name: string, extra: Record<string, unknown> = {}) => ({
    state: 'playing',
    supportedFeatures: MEDIA_FEATURE_PLAY,
    rawAttributes: { friendly_name: name, media_title: 'Song for Athene', ...extra },
  });

  it('puts a player on the card of the Music Assistant player that plays through it', () => {
    const model = buildMediaSurfaceModel({
      states: {
        'media_player.casa_ui_laptop': playing('Casa UI Laptop'),
        'media_player.casa_ui_laptop_2': playing('Casa UI Laptop', { active_queue: 'media_player.casa_ui_laptop' }),
        'media_player.living_room_tv': { state: 'idle', supportedFeatures: MEDIA_FEATURE_PLAY, rawAttributes: { friendly_name: 'Living Room TV', active_queue: 'up9c305b57e2b5' } },
      },
      entityRegistry: [
        entity('media_player.casa_ui_laptop', 'device-browser', 'casaui'),
        entity('media_player.casa_ui_laptop_2', 'device-mass', 'music_assistant'),
        entity('media_player.living_room_tv', 'device-tv', 'music_assistant'),
      ],
      deviceRegistry: [device('device-browser', 'Casa UI Laptop'), device('device-mass', 'Casa UI Laptop'), device('device-tv', 'Living Room TV')],
      areas: [],
    });
    expect(model.cardCount).toBe(2);
    expect(model.activeGroups).toHaveLength(1);
    const [card] = model.activeGroups;
    expect(card?.entityIds.sort()).toEqual(['media_player.casa_ui_laptop', 'media_player.casa_ui_laptop_2']);
    expect(card?.mergeEvidence).toBe('driver');
  });

  it('keeps a mirror of a player the house cannot reach on one card, by the name it was built from', () => {
    const offline = (name: string) => ({
      state: 'unavailable',
      supportedFeatures: MEDIA_FEATURE_PLAY,
      rawAttributes: { friendly_name: name },
    });
    const model = buildMediaSurfaceModel({
      states: {
        'media_player.casa_ui_tablet': offline('Casa UI tablet'),
        'media_player.casa_ui_tablet_2': offline('Casa UI tablet'),
      },
      entityRegistry: [
        entity('media_player.casa_ui_tablet', 'device-tablet', 'casaui'),
        entity('media_player.casa_ui_tablet_2', 'device-tablet-mass', 'music_assistant'),
      ],
      deviceRegistry: [device('device-tablet', 'Casa UI tablet'), device('device-tablet-mass', 'Casa UI tablet')],
      areas: [],
    });
    expect(model.cardCount).toBe(1);
    expect(model.offlineGroups).toHaveLength(1);
    expect(model.offlineGroups[0]?.entityIds.sort()).toEqual([
      'media_player.casa_ui_tablet',
      'media_player.casa_ui_tablet_2',
    ]);
  });

  it('leaves two unreachable players apart when the name does not say which one is the mirror', () => {
    const offline = (name: string) => ({
      state: 'unavailable',
      supportedFeatures: MEDIA_FEATURE_PLAY,
      rawAttributes: { friendly_name: name },
    });
    const model = buildMediaSurfaceModel({
      states: {
        'media_player.kitchen_speaker': offline('Kitchen'),
        'media_player.kitchen_display': offline('Kitchen'),
        'media_player.mass_kitchen': offline('Kitchen'),
      },
      entityRegistry: [
        entity('media_player.kitchen_speaker', 'device-speaker', 'cast'),
        entity('media_player.kitchen_display', 'device-display', 'cast'),
        entity('media_player.mass_kitchen', 'device-mass-kitchen', 'music_assistant'),
      ],
      deviceRegistry: [
        device('device-speaker', 'Kitchen speaker'),
        device('device-display', 'Kitchen display'),
        device('device-mass-kitchen', 'Kitchen'),
      ],
      areas: [],
    });
    expect(model.cardCount).toBe(3);
  });

  it('takes the account that repeats a playing track out of now playing, and only then', () => {
    const registry = [
      entity('media_player.living_room_tv', 'device-tv', 'music_assistant'),
      entity('media_player.spotify_ana', 'device-spotify', 'spotify'),
    ];
    const devices = [device('device-tv', 'Living Room TV'), device('device-spotify', 'A Spotify account')];
    const account = (title: string) => ({ state: 'playing', supportedFeatures: MEDIA_FEATURE_PLAY, rawAttributes: { friendly_name: 'A Spotify account', media_title: title } });
    const tv = { state: 'playing', supportedFeatures: MEDIA_FEATURE_PLAY, rawAttributes: { friendly_name: 'Living Room TV', media_title: 'Hanging Around (1996 Remaster)' } };

    const repeated = buildMediaSurfaceModel({
      states: { 'media_player.living_room_tv': tv, 'media_player.spotify_ana': account('Hanging Around - 1996 Remaster') },
      entityRegistry: registry,
      deviceRegistry: devices,
      areas: [],
    });
    expect(repeated.activeGroups.map((group) => group.name)).toEqual(['Living Room TV']);
    expect(repeated.activeCount).toBe(1);
    // Still on the page, among the other players.
    expect(repeated.areaSections.flatMap((section) => section.groups.map((group) => group.name))).toEqual(['A Spotify account']);

    // The player stopped and still holds the track: the account, which cannot
    // be told to play, does not take its place.
    const stopped = buildMediaSurfaceModel({
      states: {
        'media_player.living_room_tv': { ...tv, state: 'idle' },
        'media_player.spotify_ana': account('Hanging Around - 1996 Remaster'),
      },
      entityRegistry: registry,
      deviceRegistry: devices,
      areas: [],
    });
    expect(stopped.activeGroups).toEqual([]);

    // Playing something else (on a phone, say): it keeps its own card.
    const apart = buildMediaSurfaceModel({
      states: { 'media_player.living_room_tv': tv, 'media_player.spotify_ana': account('Another Song') },
      entityRegistry: registry,
      deviceRegistry: devices,
      areas: [],
    });
    expect(apart.activeGroups.map((group) => group.name)).toEqual(['Living Room TV', 'A Spotify account']);
  });
});

describe('speaker groups', () => {
  const grouping = MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE | MEDIA_FEATURE_GROUPING;
  const states: HaEntityStateMap = {
    'media_player.living': {
      state: 'playing',
      supportedFeatures: grouping,
      mediaTitle: 'Sixteen Tons',
      rawAttributes: { group_members: ['media_player.living'] },
    },
    'media_player.kitchen': { state: 'idle', supportedFeatures: grouping, rawAttributes: {} },
    'media_player.bedroom': { state: 'off', supportedFeatures: grouping, rawAttributes: {} },
    'media_player.office': { state: 'unavailable', supportedFeatures: grouping, rawAttributes: {} },
    'media_player.chromecast': { state: 'idle', supportedFeatures: grouping, rawAttributes: {} },
    'media_player.tv': { state: 'idle', supportedFeatures: MEDIA_FEATURE_PLAY, rawAttributes: {} },
  };
  const entityRegistry = [
    entity('media_player.living', 'device-living', 'sonos', 'living'),
    entity('media_player.kitchen', 'device-kitchen', 'sonos', 'kitchen'),
    entity('media_player.bedroom', 'device-bedroom', 'sonos'),
    entity('media_player.office', 'device-office', 'sonos'),
    entity('media_player.chromecast', 'device-cast', 'cast'),
    entity('media_player.tv', 'device-tv', 'sonos'),
  ];
  const deviceRegistry = [
    device('device-living', 'Living speaker'),
    device('device-kitchen', 'Kitchen speaker'),
    device('device-bedroom', 'Bedroom speaker'),
    device('device-office', 'Office speaker'),
    device('device-cast', 'Chromecast'),
    device('device-tv', 'Television'),
  ];
  const areas = [
    { area_id: 'living', name: 'Sufragerie' },
    { area_id: 'kitchen', name: 'Bucătărie' },
  ];

  const build = (overrides: HaEntityStateMap = {}) =>
    buildMediaSurfaceModel({ states: { ...states, ...overrides }, entityRegistry, deviceRegistry, areas });

  it('lets a playing player move or add its music to the rooms that can take it', () => {
    const options = resolveMediaGroupingOptions(build(), 'media_player.living');

    expect(options).toMatchObject({ source: 'media_player.living', isPlaying: true, isGrouped: false, groupedWith: [] });
    // Idle and off players answer and can join. The unreachable one, the one
    // on another integration and the one without the feature cannot.
    expect(options?.targets).toEqual([
      { groupId: 'device:device-bedroom', entityId: 'media_player.bedroom', name: 'Bedroom speaker', areaName: undefined },
      { groupId: 'device:device-kitchen', entityId: 'media_player.kitchen', name: 'Kitchen speaker', areaName: 'Bucătărie' },
    ]);
  });

  it('offers nowhere to send the music while nothing plays', () => {
    const options = resolveMediaGroupingOptions(build(), 'media_player.kitchen');

    expect(options).toMatchObject({ source: 'media_player.kitchen', isPlaying: false, isGrouped: false });
    expect(options?.targets).toEqual([]);
  });

  it('names the company of a grouped player and leaves its members out of the targets', () => {
    const members = ['media_player.living', 'media_player.kitchen'];
    const grouped = build({
      'media_player.living': { state: 'playing', supportedFeatures: grouping, rawAttributes: { group_members: members } },
      'media_player.kitchen': { state: 'playing', supportedFeatures: grouping, rawAttributes: { group_members: members } },
    });

    const living = resolveMediaGroupingOptions(grouped, 'media_player.living');
    expect(living).toMatchObject({ isGrouped: true, groupedWith: ['Kitchen speaker'] });
    expect(living?.targets.map((target) => target.entityId)).toEqual(['media_player.bedroom']);

    const kitchen = resolveMediaGroupingOptions(grouped, 'media_player.kitchen');
    expect(kitchen).toMatchObject({ source: 'media_player.kitchen', isGrouped: true, groupedWith: ['Living speaker'] });
  });

  it('keeps a paused group leavable but offers no move until it plays again', () => {
    const paused = build({
      'media_player.living': {
        state: 'paused',
        supportedFeatures: grouping,
        rawAttributes: { group_members: ['media_player.living', 'media_player.kitchen'] },
      },
    });

    expect(resolveMediaGroupingOptions(paused, 'media_player.living')).toMatchObject({
      isPlaying: false,
      isGrouped: true,
      targets: [],
    });
  });

  it('offers nothing for a player that does not answer', () => {
    expect(resolveMediaGroupingOptions(build(), 'media_player.office')).toBeNull();
  });
});
