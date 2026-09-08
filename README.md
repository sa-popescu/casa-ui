# Casa UI

A responsive dashboard and visual builder for Home Assistant, in English,
Romanian, Italian and French.

Casa UI runs as a Home Assistant custom panel. It reads live state over the
panel bridge, stores its shared layout in Home Assistant rather than in the
browser, and gives every household member the same dashboard on desktop,
tablet and phone.

This is a private fork, maintained for one installation and developed inward.
It is not published through HACS. See [NOTICE.md](NOTICE.md) for where the code
came from and what the licence requires.

## Install

The integration lives in `custom_components/casaui/` and is installed by
copying it onto the Home Assistant host.

```bash
npm install
npm run build
npm run deploy          # copies to the host in ~/.ssh/config as "haos"
ssh haos 'ha core restart'
```

`scripts/deploy-to-homeassistant.sh` backs up the current install into
`/config` before replacing it, and prints the path so a rollback is one
extraction away. Pass a different SSH host as the first argument.

After the restart, add **Casa UI** from Settings, Devices and services. It
registers a single config entry and a sidebar panel at `/casaui`.

## Develop

```bash
npm run dev             # Vite dev server on port 3000
npm run verify          # typecheck, locale parity, unit tests, build, budget
npm run test:unit       # vitest
npm run test:e2e        # playwright
```

`npm run verify` is the gate to run before deploying. It covers what used to be
split across several release scripts.

## Languages

Four locales ship complete: `en`, `ro`, `it`, `fr`. English is the default and
the first fallback, so an incomplete catalog can never leak another language
into the interface.

```bash
npm run i18n:parity     # every locale exposes the same keys
npm run i18n:audit      # finds interface copy still hardcoded in Italian
```

`src/i18n/localeCompleteness.test.ts` fails the suite when a locale is missing
a key, carries a blank message, or drops an interpolation placeholder that the
English reference has. Romanian terminology is recorded in
[docs/romanian-glossary.md](docs/romanian-glossary.md).

To add a language, add its code to `SUPPORTED_LOCALES` in
`src/i18n/I18nProvider.tsx` and a block to every catalog under `src/i18n/`. The
parity script tells you exactly what is missing.

## Layout

```
custom_components/casaui/   Home Assistant integration: config flow, panel registration
src/i18n/                   Translation catalogs, one module per feature area
src/pages/                  Route components
src/components/dashboard/   Grid engine, builder sidebar, main board
src/components/widgets/     Device cards
src/services/               Home Assistant transport, persistence, security
docs/                       Architecture, security and operational notes
scripts/                    Verification, deployment and the rename script
```

## Renaming

The Home Assistant domain, panel path and display name are set in one place and
changed with one command:

```bash
node scripts/rebrand.mjs --domain <domain> --name "<Display Name>" --repo <owner/repo>
```

Renaming the domain creates a new config entry: the old one has to be removed
and the shared layout re-saved.

## Licence

GPL-3.0. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).
