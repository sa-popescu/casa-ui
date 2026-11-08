import { DEVICE_MAX_TEXT_LENGTH } from '../../../services/deviceProtocol';

/**
 * Quick phrases for the message dialog: a few the app offers, and those saved
 * on this device ("+ Save phrase"). Kept in this browser only: they are one
 * person's shortcuts, not the household's.
 */

const STORAGE_KEY = 'casaui.equipment.phrases.v1';
export const MAX_SAVED_PHRASES = 8;

export const DEFAULT_PHRASE_KEYS = [
  'equipment.phrase.dinner',
  'equipment.phrase.comeHere',
  'equipment.phrase.leaving',
  'equipment.phrase.callMe',
] as const;

function clean(text: string) {
  return text.trim().replace(/\s+/g, ' ').slice(0, DEVICE_MAX_TEXT_LENGTH);
}

export function parseSavedPhrases(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const phrases = value.filter((item): item is string => typeof item === 'string').map(clean).filter(Boolean);
    return [...new Set(phrases)].slice(0, MAX_SAVED_PHRASES);
  } catch {
    return [];
  }
}

export function readSavedPhrases(): string[] {
  try {
    return parseSavedPhrases(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function write(phrases: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(phrases));
  } catch {
    // Not remembered on this device; the dialog still shows it until closed.
  }
}

/** Saves a phrase first in the list; the oldest goes past the limit. */
export function savePhrase(current: readonly string[], text: string): string[] {
  const phrase = clean(text);
  if (!phrase) return [...current];
  const next = [phrase, ...current.filter((item) => item !== phrase)].slice(0, MAX_SAVED_PHRASES);
  write(next);
  return next;
}

export function removePhrase(current: readonly string[], text: string): string[] {
  const next = current.filter((item) => item !== text);
  write(next);
  return next;
}
