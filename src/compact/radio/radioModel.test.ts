import { describe, expect, it } from 'vitest';
import { HA_PANEL_RADIO_STREAM_PATH } from '../../hooks/useHaPanelBridgeConnection';
import {
  groupRadioStations,
  listRadioPlayers,
  parseLogosPending,
  parseRadioStations,
  radioStreamPath,
  reconnectDelay,
  silentWavBytes,
  stationLabel,
  stationMonogram,
  stationTone,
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
    expect(groups[0].stations.map((entry) => entry.name)).toEqual(['Radio Guerilla', 'Europa FM Romania', 'Radio ZU']);
    expect(stationLabel(groups[1].stations[0])).toBe('Groove Salad');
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
});
