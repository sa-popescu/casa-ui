# Casa UI documentation

Start with the [README](../README.md) for what Casa UI is and how to install
it. The pages below go further.

## Using Casa UI

- [Installation](installation.md): HACS, the release zip, the first launch,
  options, removing, troubleshooting
- [Updates and rollback](update-and-rollback.md): before and after an update,
  going back to an earlier release
- [Feature status](feature-status.md): what is available, what is optional and
  what needs something else installed
- [Security and privacy](security-and-privacy.md): permissions, what is stored
  where, error reports and diagnostics

## Working on Casa UI

- [Contributing](../CONTRIBUTING.md): setting up, checks, pull requests
- [Architecture notes](architecture.md): the integration, the panel bridge and
  the app; the three test layers; language catalogs; the entity store
- [Appliance profiles](appliance-profiles.md): how Dispozitive › Aparate
  recognises an appliance and builds its page from data, and the shape of the
  household's own profiles
- [Home Assistant panel bridge](home-assistant-panel-bridge.md): the panel
  script (built from this document) and every message it lets through
- [Installing from source](deploy-from-source.md): building and installing over
  SSH with the deploy script, its health check and rollback
- [Release checklist](release-checklist.md): making a release that HACS can
  install
- [Theme system](theme-system.md): appearance, backgrounds and accents
- [Security headers](security-headers.md): the content security policy of the
  build
- [Security checklist](security-checklist.md) and the
  [audit exception register](security-audit-exceptions.md)
- [Command reliability checklist](command-reliability-checklist.md)
- [Translations](translations.md): the language files, adding a language
  or a text, the checks
- [Internationalization handoff](i18n-handoff.md) (the state in September
  2026, kept for its history) and the
  [Romanian glossary](romanian-glossary.md)

## Licence

[LICENSE](../LICENSE), [NOTICE.md](../NOTICE.md) and
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
