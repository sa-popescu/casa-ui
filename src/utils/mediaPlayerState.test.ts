import { describe, expect, it } from 'vitest';
import { normalizeMediaPlayerStateKey, translateMediaPlayerState } from './mediaPlayerState';

describe('media player state translation', () => {
  it('translates official media-player states with the default locale', () => {
    expect(translateMediaPlayerState('playing')).toBe('Playing');
    expect(translateMediaPlayerState('paused')).toBe('Paused');
    expect(translateMediaPlayerState('idle')).toBe('Idle');
    expect(translateMediaPlayerState('buffering')).toBe('Buffering');
    expect(translateMediaPlayerState('on')).toBe('On');
    expect(translateMediaPlayerState('off')).toBe('Off');
    expect(translateMediaPlayerState('standby')).toBe('Standby');
    expect(translateMediaPlayerState('unavailable')).toBe('Unavailable');
    expect(translateMediaPlayerState('unknown')).toBe('Unknown');
  });

  it('follows the locale the caller passes in', () => {
    expect(translateMediaPlayerState('playing', undefined, 'it')).toBe('In riproduzione');
    expect(translateMediaPlayerState('paused', undefined, 'ro')).toBe('În pauză');
    expect(translateMediaPlayerState('unknown', undefined, 'fr')).toBe('Inconnu');
    expect(translateMediaPlayerState('unknown', 'Custom fallback', 'fr')).toBe('Custom fallback');
  });

  it('keeps translated labels normalizable for downstream UI logic', () => {
    expect(normalizeMediaPlayerStateKey('In riproduzione')).toBe('playing');
    expect(normalizeMediaPlayerStateKey('In pausa')).toBe('paused');
    expect(normalizeMediaPlayerStateKey('Non disponibile')).toBe('unavailable');
    expect(normalizeMediaPlayerStateKey('Spento')).toBe('off');
  });
});
