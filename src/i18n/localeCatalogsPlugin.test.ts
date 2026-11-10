// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listLocaleCodes, readMergedCatalog } from '../../scripts/localeCatalogsPlugin';

// A folder of language files as someone adding a language would leave it.
const directory = mkdtempSync(path.join(tmpdir(), 'casaui-locales-'));
const write = (name: string, content: unknown) => writeFileSync(path.join(directory, name), typeof content === 'string' ? content : JSON.stringify(content));
write('en.json', { 'a.title': 'Title', 'a.save': 'Save', 'a.count': '{count} rooms' });
write('de.json', { 'a.title': 'Titel', 'old.key': 'Alt' });
write('notes.txt', 'not a language');
write('en-GB.json', {});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe('the language files, as the build serves them', () => {
  it('finds a language by its file, and nothing else in the folder', () => {
    expect(listLocaleCodes(directory)).toEqual(['de', 'en']);
  });

  it('shows in English what a language has not translated yet, and drops keys the reference no longer has', () => {
    expect(readMergedCatalog('de', directory)).toEqual({ 'a.title': 'Titel', 'a.save': 'Save', 'a.count': '{count} rooms' });
    expect(readMergedCatalog('en', directory)).toEqual({ 'a.title': 'Title', 'a.save': 'Save', 'a.count': '{count} rooms' });
  });

  it('refuses a file that is not key and text, naming it', () => {
    write('fr.json', { 'a.title': { nested: 'no' } });
    expect(() => readMergedCatalog('fr', directory)).toThrow(/fr\.json: "a\.title" is not text/);
    write('it.json', '{ not json');
    expect(() => readMergedCatalog('it', directory)).toThrow();
  });

  it('serves the shipped languages whole', () => {
    const english = readMergedCatalog('en');
    for (const code of listLocaleCodes()) expect(Object.keys(readMergedCatalog(code))).toEqual(Object.keys(english));
  });
});
