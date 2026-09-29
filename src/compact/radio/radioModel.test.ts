import { describe, expect, it } from 'vitest';
import { HA_PANEL_RADIO_STREAM_PATH } from '../../hooks/useHaPanelBridgeConnection';
import {
  groupRadioStations,
  listRadioPlayers,
  parseRadioStations,
  radioStreamPath,
  reconnectDelay,
  silentWavBytes,
  stationLabel,
} from './radioModel';

describe('radio model', () => {
  it('keeps only library radios with a name, and https logos only', () => {
    const stations = parseRadioStations({
      stations: [
        { uri: 'library://radio/51', name: 'Radio ZU', image: 'https://radiozu.ro/favicon-96x96.png', favorite: false },
        { uri: 'library://radio/47', name: ' Radio România Actualități ', image: 'http://insecure.example/logo.png' },
        { uri: 'library://track/3', name: 'A track' },
        { uri: 'radiobrowser://radio/abc', name: 'Not in the library' },
        { uri: 'library://radio/9', name: '' },
      ],
    });
    expect(stations).toEqual([
      { uri: 'library://radio/51', name: 'Radio ZU', image: 'https://radiozu.ro/favicon-96x96.png', favorite: false },
      { uri: 'library://radio/47', name: 'Radio România Actualități', image: null, favorite: false },
    ]);
    expect(parseRadioStations(null)).toEqual([]);
  });

  it('puts the owner\'s stations before SomaFM, favourites first', () => {
    const groups = groupRadioStations(
      [
        { uri: 'library://radio/15', name: 'SomaFM: Groove Salad', image: null, favorite: false },
        { uri: 'library://radio/51', name: 'Radio ZU', image: null, favorite: false },
        { uri: 'library://radio/58', name: 'Europa FM Romania', image: null, favorite: false },
        { uri: 'library://radio/53', name: 'Radio Guerilla', image: null, favorite: true },
      ],
      'ro',
    );
    expect(groups.map((group) => group.id)).toEqual(['local', 'somafm']);
    expect(groups[0].stations.map((station) => station.name)).toEqual(['Radio Guerilla', 'Europa FM Romania', 'Radio ZU']);
    expect(stationLabel(groups[1].stations[0])).toBe('Groove Salad');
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
});
