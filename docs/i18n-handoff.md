# Internationalization handoff

Last updated: 8 September 2026. Kept for its history: since November 2026
the texts are one JSON file per language in `src/i18n/locales`, and
[Translations](translations.md) describes how they are organised and checked.
What is said below about catalog modules and `translations.ts` no longer
holds.

## Release goal

The multilingual release is no longer gated on a subset of routes. Every application route is expected to be complete end-to-end in all four languages, and "complete" includes nested pages, the Builder and any reachable panel, popups, confirmations, errors, empty states, accessible labels and responsive copy.

There is no longer a localized `Coming soon` gate on any route. The security, automations and consumption routes used to be Italian-only behind that gate; they are translated and the gate is gone. The automations workspace no longer has an availability placeholder either: the `automations.comingSoon.*` keys were removed along with it.

## Completed state

- Central provider in `src/i18n/I18nProvider.tsx`.
- Typed catalogs split across the modules in `src/i18n/`, aggregated by `src/i18n/translations.ts`.
- The app never imports those modules at run time: the build serves each language as its own chunk (`localeCatalogsPlugin` in `vite.config.ts`), `main.tsx` loads the starting one before the first render and `I18nProvider` loads the next before switching. Loaded catalogs live in `src/i18n/catalogStore.ts`; unit tests register all four through `src/test/setupCatalogs.ts`. Authoring is unchanged.
- Available languages: `it`, `en`, `fr`, `ro`, declared as `SUPPORTED_LOCALES` in `src/i18n/I18nProvider.tsx`. Romanian is complete.
- English is the default locale (`DEFAULT_LOCALE`) and the first fallback; Italian is the second (`FALLBACK_LOCALES = ['en', 'it']`). A key missing everywhere returns the key itself instead of a blank string.
- Initial language taken from Home Assistant, then from the browser, with English as the default when neither yields a supported locale.
- Explicit preference saved only on the current device.
- Language selector in the Profile page (`src/components/settings/ModernProfilePage.tsx`).
- Romanian terminology is recorded in `docs/romanian-glossary.md`. That file is the reference other translation work is checked against; the Romanian in it is deliberate, not an untranslated leftover.
- Main navigation shell, Profile, onboarding, setup, organization and reconnection.
- Home: greeting, notifications, Undo/Redo, save indicator, main Edit Mode actions and their dialogs; component catalog, destination selection, breakpoint preview, draft recovery, connection status, initial guide and stack/remote-version dialogs.
- Home contextual panels completed: Light, Switch, Cover, Climate, Media Player, Sensor and Lock, including their activity states.
- `/rooms` migrated, including:
  - titles, sections, forms, floor and room management;
  - device selection, addition, moving and removal;
  - empty states, errors and confirmations;
  - real Home Assistant domains and states for lights, switches, fans, media players, covers, locks, binary sensors and climate;
  - the `Press and hold to organize` guide;
  - time formatting following the active language.
- `/settings` completed end-to-end, including previews, entity and device inventory, Attention Center, Home Assistant connection, people and access, data and backup, version history, system, support, shell and nested navigation.
- `/appgallery` and the Irrigation app completed: launcher, dedicated shell, overview, zones, scheduling, calendar, consumption, configuration, operational messages and demo previews of the upcoming apps.
- `/security`, `/automations` and the consumption route are translated in every locale, with their own catalogs in `src/i18n/securityTranslations.ts`, `src/i18n/automationsTranslations.ts` and `src/i18n/consumptionTranslations.ts`.
- Home Assistant inventory states, anomalies and domains are translated in the interface without altering entity, device, area or person names supplied by the server.
- Home Assistant integration translations in `custom_components/casaui/translations/`: `en.json`, `fr.json`, `it.json` and `ro.json`.

## Automated guards

- `scripts/check-locale-parity.mjs` checks that every locale block in the `src/i18n` modules exposes the same keys. Run it with `npm run i18n:parity`. It is part of `npm run verify`.
- `scripts/find-untranslated-strings.mjs` finds interface copy still hardcoded in Italian anywhere under `src/`. Run it with `npm run i18n:audit`. It supersedes `scripts/check-i18n-scope.mjs`, which only covered a handful of directories and a short word list, and so missed whole files. The older script is still reachable as `npm run i18n:scope`.
- `src/i18n/localeCompleteness.test.ts` fails the suite on a missing key, a blank message, or a dropped interpolation placeholder, and also asserts the English-then-Italian fallback order.

## Checks already passed

- `npm run check`
- `npm run i18n:parity`
- `npm run i18n:audit`: no obvious Italian UI string in the multilingual scope.
- `npm run test:unit -- src/components/settings src/pages/SettingsDashboard.test.tsx`
  - 23 files and 82 tests passed;
  - including explicit cases for English and French.
- `npm run test:unit -- src/components/rooms/RoomSectionInteractionGuide.test.tsx`
  - 2 tests passed;
  - explicitly selected English covered as well.
- `npm run test:unit -- src/pages/AppGallery.i18n.test.jsx src/pages/AppGallery.irrigation.test.jsx src/components/apps`
  - 11 files and 36 tests passed;
  - English launcher and French Irrigation workspace covered.
- 20 targeted tests for panels, cards and the Attention Center.
- 8 final targeted tests for Light and Climate.

## Rules that still apply

Do not translate entity, device, area or person names, or any other content coming from Home Assistant. The same holds for demo data: names supplied by Home Assistant or by the demonstration dataset stay unchanged intentionally.

When adding a key, add it to every locale block in the same module. Parity, completeness and placeholder consistency are enforced automatically, so a partial addition fails the suite rather than silently shipping a blank or an Italian string.

## Remaining work

- Manually test desktop, tablet and smartphone in the four languages.
- Check clipping, buttons that are too narrow and bottom sheets with the longer French and Romanian copy.
- Run `npm run verify` before any release.

## Notes on the worktree

The worktree contains many earlier changes and all of them must be preserved. Do not use resets, destructive checkouts or bulk cleanups. Before creating commits or a release, deliberately separate the i18n checkpoint from the other changes, or verify the whole set together.
