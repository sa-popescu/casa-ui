import { describe, expect, it } from 'vitest';
import { isTvNavigationTarget } from '../tv/tvRoute';
import {
  isLibraryNavigationTarget,
  isRadioNavigationTarget,
  LIBRARY_ROUTE,
  mediaTabOf,
  RADIO_ROUTE,
} from './mediaTabRoute';

describe('Media tab routes', () => {
  it('opens Radio and the library under Media, for browser and hash routes', () => {
    expect(isRadioNavigationTarget(RADIO_ROUTE)).toBe(true);
    expect(isLibraryNavigationTarget(LIBRARY_ROUTE)).toBe(true);
    expect(isRadioNavigationTarget('/media?tab=Radio&x=1')).toBe(true);
    expect(isLibraryNavigationTarget('/local/casaui/index.html#/media?tab=library')).toBe(true);
    expect(mediaTabOf('https://ha.example.test/casaui/index.html#media?tab=radio')).toBe('radio');
  });

  it('keeps each tab apart, and TV where it was', () => {
    expect(mediaTabOf('/media?tab=tv')).toBe('tv');
    expect(isTvNavigationTarget(RADIO_ROUTE)).toBe(false);
    expect(isTvNavigationTarget(LIBRARY_ROUTE)).toBe(false);
    expect(isRadioNavigationTarget(LIBRARY_ROUTE)).toBe(false);
    expect(isLibraryNavigationTarget(RADIO_ROUTE)).toBe(false);
  });

  it('leaves Media itself and other pages alone', () => {
    expect(mediaTabOf('/media')).toBeNull();
    expect(mediaTabOf('/media?tab=podcasts')).toBe('podcasts');
    expect(mediaTabOf('/media?tab=videos')).toBeNull();
    expect(mediaTabOf('/home?tab=radio')).toBeNull();
    expect(mediaTabOf('')).toBeNull();
  });
});
