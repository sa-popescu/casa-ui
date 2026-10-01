import { describe, expect, it } from 'vitest';
import { HA_PANEL_RADIO_STREAM_PATH } from '../../hooks/useHaPanelBridgeConnection';
import { at } from '../../test/must';
import {
  arrangeRadioStations,
  clampVolume,
  filterRadioStations,
  radioShelfStations,
  groupRadioStations,
  listRadioPlayers,
  parseLogosPending,
  parseRadioStations,
  parseRecentStations,
  parseStoredVolume,
  playerVolume,
  pushRecentStation,
  radioStreamPath,
  recentStationsFrom,
  reconnectDelay,
  roundVolume,
  silentWavBytes,
  sleepFadeLevel,
  sleepMinutesLeft,
  stationLabel,
  stationMonogram,
  stationTone,
  withFavorite,
} from './radioModel';

const station = (name: string, favorite = false) => ({ uri: 'library://radio/1', name, logo: null, favorite });

describe('radio model', () => {
  it('keeps only library radios with a name, and inline logos only', () => {
    const stations = parseRadioStations({
      stations: [
        { uri: 'library://radio/51', name: 'Radio ZU', logo: 'data:image/webp;base64,UklGRg==', favorite: false },
        { uri: 'library://radio/47', name: ' Radio România Actualități ', logo: 'https://radiozu.ro/favicon-96x96.png' },
        { uri: 'library://track/3', name: 'A track' },
        { uri: 'radiobrowser://radio/abc', name: 'Not in the library' },
        { uri: 'library://radio/9', name: '' },
      ],
      logos_pending: 3,
    });
    expect(stations).toEqual([
      { uri: 'library://radio/51', name: 'Radio ZU', logo: 'data:image/webp;base64,UklGRg==', favorite: false },
      { uri: 'library://radio/47', name: 'Radio România Actualități', logo: null, favorite: false },
    ]);
    expect(parseRadioStations(null)).toEqual([]);
    expect(parseLogosPending({ stations: [], logos_pending: 3 })).toBe(3);
    expect(parseLogosPending({ stations: [] })).toBe(0);
  });

  it('puts the owner\'s stations before SomaFM, favourites first', () => {
    const groups = groupRadioStations(
      [
        { ...station('SomaFM: Groove Salad'), uri: 'library://radio/15' },
        { ...station('Radio ZU'), uri: 'library://radio/51' },
        { ...station('Europa FM Romania'), uri: 'library://radio/58' },
        { ...station('Radio Guerilla', true), uri: 'library://radio/53' },
      ],
      'ro',
    );
    expect(groups.map((group) => group.id)).toEqual(['local', 'somafm']);
    expect(at(groups, 0).stations.map((entry) => entry.name)).toEqual(['Radio Guerilla', 'Europa FM Romania', 'Radio ZU']);
    expect(stationLabel(at(at(groups, 1).stations, 0))).toBe('Groove Salad');
  });

  it('gives stations without a logo a telling monogram and a steady tone', () => {
    const names = ['Pro FM', 'Radio Guerilla', 'Dance FM 89.5 Bucharest', 'Radio România Cultural', 'One FM Dance', 'SomaFM: Groove Salad', 'FM'];
    expect(names.map((name) => stationMonogram(station(name)))).toEqual(['P', 'G', 'D', 'C', 'OD', 'GS', 'F']);
    expect(stationTone(station('Pro FM'))).toBe(stationTone(station('Pro FM')));
  });

  it('builds the relay path the panel bridge agrees to sign', () => {
    const path = radioStreamPath('library://radio/51');
    expect(path).toBe('/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F51');
    expect(HA_PANEL_RADIO_STREAM_PATH.test(path)).toBe(true);
  });

  it('offers the Music Assistant players that answer, hidden ones included', () => {
    const players = listRadioPlayers(
      {
        'media_player.living_room_tv': { state: 'idle', rawAttributes: { friendly_name: 'Living Room TV' } },
        'media_player.bedroom_tv': { state: 'unavailable', rawAttributes: { friendly_name: 'Bedroom TV' } },
        'media_player.spotify_spopescu': { state: 'idle', rawAttributes: { friendly_name: 'Spotify' } },
      },
      [
        { entityId: 'media_player.living_room_tv', platform: 'music_assistant', hiddenBy: 'user', deviceId: 'tv' },
        { entityId: 'media_player.bedroom_tv', platform: 'music_assistant' },
        { entityId: 'media_player.spotify_spopescu', platform: 'spotify' },
      ],
      [{ id: 'tv', areaId: 'sufragerie' }],
      new Map([['sufragerie', 'Sufragerie']]),
      'ro',
    );
    expect(players).toEqual([{ entityId: 'media_player.living_room_tv', name: 'Living Room TV', areaName: 'Sufragerie' }]);
  });

  it('retries quickly at first, then every 30 seconds', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(reconnectDelay)).toEqual([1000, 2000, 5000, 10000, 20000, 30000, 30000]);
  });

  it('makes a valid silent WAV for the iOS unlock', () => {
    const bytes = silentWavBytes();
    const text = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 12)).toBe('WAVE');
    expect(bytes.length).toBe(844);
    expect(bytes[500]).toBe(128);
  });

  it('marks one station as a favourite and leaves the others as they were', () => {
    const stations = [
      { ...station('Radio ZU'), uri: 'library://radio/51' },
      { ...station('Radio Guerilla', true), uri: 'library://radio/53' },
    ];
    const next = withFavorite(stations, 'library://radio/51', true);
    expect(next.map((entry) => entry.favorite)).toEqual([true, true]);
    expect(next[1]).toBe(stations[1]);
    expect(withFavorite(stations, 'library://radio/53', true)[1]).toBe(stations[1]);
    expect(at(stations, 0).favorite).toBe(false);
  });

  it('remembers a sane device volume only', () => {
    expect(parseStoredVolume('0.35')).toBe(0.35);
    expect(parseStoredVolume('0')).toBe(0);
    for (const raw of [null, '', '  ', 'loud', '1.5', '-0.1', 'NaN']) {
      expect(parseStoredVolume(raw)).toBeNull();
    }
    expect([clampVolume(-1), clampVolume(2), clampVolume(Number.NaN), clampVolume(0.4)]).toEqual([0, 1, 1, 0.4]);
    expect(roundVolume(0.23456)).toBe(0.23);
  });

  it('offers a player volume only when the player takes one and reports it', () => {
    expect(playerVolume({ supported_features: 8320575, volume_level: 0.2 })).toBe(0.2);
    // Idle Music Assistant TVs report no level.
    expect(playerVolume({ supported_features: 8320575, volume_level: null })).toBeNull();
    // No VOLUME_SET (4) among the features.
    expect(playerVolume({ supported_features: 8320571, volume_level: 0.2 })).toBeNull();
    expect(playerVolume({ volume_level: 0.2 })).toBeNull();
    expect(playerVolume(undefined)).toBeNull();
    expect(playerVolume({ supported_features: 4, volume_level: 3 })).toBe(1);
  });

  it('fades out over the last half minute of the sleep timer', () => {
    expect(sleepFadeLevel(10 * 60_000)).toBe(1);
    expect(sleepFadeLevel(30_000)).toBe(1);
    expect(sleepFadeLevel(15_000)).toBe(0.5);
    expect(sleepFadeLevel(0)).toBe(0);
    expect(sleepFadeLevel(-5)).toBe(0);
    expect(sleepFadeLevel(Number.NaN)).toBe(0);
    const start = 1_000_000;
    expect(sleepMinutesLeft(start + 15 * 60_000, start)).toBe(15);
    expect(sleepMinutesLeft(start + 14 * 60_000 + 1, start)).toBe(15);
    expect(sleepMinutesLeft(start + 20_000, start)).toBe(1);
    expect(sleepMinutesLeft(start, start + 5)).toBe(0);
  });

  it('keeps the last five stations played, most recent first, each once', () => {
    let recent: string[] = [];
    for (const id of [1, 2, 3, 2, 4, 5, 6]) recent = pushRecentStation(recent, `library://radio/${id}`);
    expect(recent).toEqual(['library://radio/6', 'library://radio/5', 'library://radio/4', 'library://radio/2', 'library://radio/3']);
    expect(parseRecentStations(JSON.stringify(recent))).toEqual(recent);
    expect(
      parseRecentStations(JSON.stringify(['library://radio/1', 'library://radio/1', 'http://example.com', 7, 'library://track/2'])),
    ).toEqual(['library://radio/1']);
    expect(parseRecentStations('{not json')).toEqual([]);
    expect(parseRecentStations('{"a":1}')).toEqual([]);
    expect(parseRecentStations(null)).toEqual([]);
    const stations = [
      { ...station('Radio ZU'), uri: 'library://radio/51' },
      { ...station('Kiss FM'), uri: 'library://radio/52' },
    ];
    // A station removed from the library since is left out.
    expect(recentStationsFrom(['library://radio/52', 'library://radio/9', 'library://radio/51'], stations).map((entry) => entry.name)).toEqual([
      'Kiss FM',
      'Radio ZU',
    ]);
  });
});

describe('the Radio page lists', () => {
  const station = (uri: string, name: string, favorite = false) => ({ uri, name, favorite, logo: null });
  const stations = [
    station('library://radio/51', 'Radio ZU'),
    station('library://radio/53', 'Radio Guerilla', true),
    station('library://radio/47', 'Radio România Actualități'),
    station('library://radio/15', 'SomaFM: Groove Salad'),
    station('library://radio/16', 'SomaFM: Drone Zone', true),
  ];

  it('puts favourites first and every station in one place only', () => {
    const arranged = arrangeRadioStations(stations, 'ro');
    // By the name shown, which drops SomaFM's prefix: "Drone Zone" comes first.
    expect(arranged.favorites.map((entry) => entry.name)).toEqual(['SomaFM: Drone Zone', 'Radio Guerilla']);
    expect(arranged.local.map((entry) => entry.name)).toEqual(['Radio România Actualități', 'Radio ZU']);
    expect(arranged.somafm.map((entry) => entry.name)).toEqual(['SomaFM: Groove Salad']);
  });

  it('finds stations by every word, without accents or case', () => {
    expect(filterRadioStations(stations, 'romania actualitati', 'ro').map((entry) => entry.uri)).toEqual(['library://radio/47']);
    expect(filterRadioStations(stations, 'RADIO', 'ro')).toHaveLength(3);
    expect(filterRadioStations(stations, 'groove', 'ro').map((entry) => entry.name)).toEqual(['SomaFM: Groove Salad']);
    expect(filterRadioStations(stations, '   ', 'ro')).toEqual([]);
  });

  it('fills the Media shelf with what was played last, then favourites', () => {
    const recent = [at(stations, 3), at(stations, 1)];
    expect(radioShelfStations(stations, recent, 'ro', 3).map((entry) => entry.uri)).toEqual([
      'library://radio/15',
      'library://radio/53',
      'library://radio/16',
    ]);
    expect(radioShelfStations(stations, [], 'ro').map((entry) => entry.name)).toEqual([
      'SomaFM: Drone Zone',
      'Radio Guerilla',
      'Radio România Actualități',
      'Radio ZU',
    ]);
  });
});
