# Translations

The texts of the interface are in `src/i18n/locales`, one JSON file per
language, named by its code: `en.json`, `fr.json`, `it.json`, `ro.json`. Each
is a flat list of key and text, sorted by key:

```json
{
  "equipment.tab.appliances": "Appliances",
  "equipment.tab.appliancesCount": "Appliances · {count}",
  "equipment.types.devicesNow": "{count, plural, =0 {no device now} one {# device now} other {# devices now}}"
}
```

`en.json` is the reference: its keys are the keys. The code asks for a text
by key (`t('equipment.tab.appliances')`), and the compiler refuses a key
`en.json` does not have.

## Adding a language

1. Copy `src/i18n/locales/en.json` to a file named by the language's code,
   say `de.json` (two or three lower-case letters, as in BCP 47).
2. Translate the texts. Keep the keys, and keep what is between braces as it
   is: `{count}` and `{name}` are filled in by the app, and in
   `{count, plural, one {…} other {…}}` only the words inside the inner
   braces are translated (`#` stands for the number). Use the plural forms
   the language has (`one`, `few`, `many`, `other`; `=0` for "none").
3. Build. Nothing else names the languages: the build finds the file, the
   language appears under Settings › Language under the name it gives
   itself ("Deutsch"), and a device whose browser or Home Assistant profile
   is in that language starts in it.

A language does not have to be finished. A key the file lacks is shown in
English, so a half-translated file works and can be completed over time;
`npm run i18n:parity` lists what is missing. To give the language a name in
the other languages' pickers, add `language.name.de` to each file (optional).

The four languages Casa UI ships are held complete: for them a missing key
fails `npm run i18n:parity` and the unit tests (`COMPLETE_LOCALES`, in the
script and in `src/i18n/localeCompleteness.test.ts`). Add a language to both
lists once it is complete, to keep it so.

Two things live outside these files: the integration's own texts (its setup
dialog and entity names in Home Assistant) in
`custom_components/casaui/translations/<code>.json`, in Home Assistant's
format, and the language of push notifications, which the integration picks
among the languages it has texts for.

## Adding or changing a text

- add the key and its English text to `en.json`, and the translations to the
  other three files (the checks fail until the shipped languages have it);
- run `node scripts/sort-locales.mjs` after adding keys by hand, so the files
  stay sorted and a change shows as a small difference;
- name keys by the place they are used, with dots: `equipment.types.title`.
  The setup wizard's keys sit under `setupWizard.` and the Rooms page's under
  `roomsPage.`; their code asks by the short name (`translateOnboarding`,
  `useRoomsTranslations`).

Romanian wording follows [the glossary](romanian-glossary.md).

## How the files reach the screen

- `scripts/localeCatalogsPlugin.ts`, a Vite plugin used by the build, the dev
  server and the unit tests, reads the folder. It serves the list of codes
  (`virtual:casa-locale/index`), each language as its own lazy chunk
  (`locale-<code>`), with the keys it lacks filled from English, and the few
  error-screen texts of every language for the entry chunk;
- `SUPPORTED_LOCALES` in `src/i18n/I18nProvider.tsx` is that list of codes;
  `AppLocale` is a language code;
- `main.tsx` loads the starting language before the first render, so no key
  is ever shown; a language change keeps the current language on screen
  until the next one has arrived (`src/i18n/catalogStore.ts`);
- a session downloads one language, about 0.33 MB. The bundle budget
  (`scripts/check-bundle-budget.mjs`) has a limit per language and counts one
  language, the largest, in the total.

## Checks

- `npm run i18n:parity`: no key outside the reference, no empty text, keys
  sorted, nothing missing in the shipped languages;
- `npm run i18n:values`: no Italian left in `en.json`, `fr.json` or `ro.json`
  (the first texts of the project were Italian);
- `npm run i18n:audit` and `npm run i18n:scope`: no text written directly in
  the code instead of a key;
- `src/i18n/localeCompleteness.test.ts`: the same placeholders in every
  language, every language named, the files and the offered languages agree;
- `src/i18n/localeCatalogsPlugin.test.ts`: a partial language falls back to
  English, a malformed file is refused by name.
