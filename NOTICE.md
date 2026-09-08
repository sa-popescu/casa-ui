# Notice

Casa UI is a fork of **Domus UI** by Mattia (`@Mattia2399`), taken from
`https://github.com/Mattia2399/DomusUI` at tag `v0.1.0-beta.14`, commit
`73700a8`.

The upstream project is licensed under the **GNU General Public License,
version 3**. This fork keeps that licence, and it applies to the whole work,
including every change made here. See `LICENSE` for the full text.

Keeping this notice is not optional. The GPL requires that the original
authorship stays visible and that changes are marked as changes, so this file
records where the code came from and what has been done to it since.

## What this fork changes

The fork is maintained privately and developed inward, for a single Home
Assistant installation, rather than distributed through HACS.

- **Four languages instead of three.** Romanian was added as a complete
  catalog, and English replaced Italian as the default and first fallback.
  Terminology is recorded in `docs/romanian-glossary.md`.
- **Every route reachable in every language.** Upstream hid the security,
  automations and consumption routes behind a "coming soon" screen for anyone
  not using Italian. They are translated and the gate is gone.
- **Locale-aware formatting.** Dates, times, numbers, weekday names, weather
  conditions and speech recognition followed a hardcoded `it-IT` in many
  places; they follow the active language now.
- **Correctness fixes** across the grid engine, device telemetry, alarm state
  handling, Web Storage access and the Home Assistant integration. The commit
  history describes each one.
- **Packaging.** The HACS manifest, release workflows and upstream issue
  templates are removed. The integration is installed locally with
  `scripts/deploy-to-homeassistant.sh`.
- **Identity.** The Home Assistant domain, panel path and display name were
  renamed from `domusos` / Domus UI to `casaui` / Casa UI. The rename is
  scripted in `scripts/rebrand.mjs`, so it can be changed again in one command.

## Redistribution

If this fork is ever shared outside the household, the GPL obligations travel
with it: recipients get the same freedoms, the source has to be available to
them, and this notice plus `LICENSE` must be included.
