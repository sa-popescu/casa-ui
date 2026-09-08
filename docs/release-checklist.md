# Beta release checklist

Updated: 2026-09-01

## Automated gate

- [x] Minimum Node fixed at 22.22.0.
- [x] TypeScript without errors.
- [x] Unit tests green.
- [x] Production build green.
- [x] Bundle under the blocking limits.
- [x] Audit without moderate, high or critical vulnerabilities.
- [x] Chromium E2E green.
- [x] Application routes immutable.
- [x] First panel/iframe setup covered by E2E.
- [x] Integration structure and local install package validatable in CI.
- [x] Light/Dark consistency verified on the main and nested routes, without mobile overflow.

Command:

```bash
npm run verify
```

## Mandatory manual testing

- [x] Panel bridge on a real Home Assistant.
- [ ] Clean local installation on a real Home Assistant.
- [ ] Update and rollback between two published releases.
- [ ] External OAuth over HTTPS.
- [ ] Owner, an Admin who is not the Owner, and a limited user.
- [ ] Backup and restore on two browsers or devices.
- [ ] Full reset on real HA: informative confirmation, progress, return to first launch and no rehydration of the old layout on a second device.
- [ ] Update from a versioned directory and rollback.
- [ ] Alarm SOS on a mock entity or a safe test installation.
- [ ] Lock `open` on an entity that exposes the latch.
- [ ] Transient Lock states and `jammed`.
- [ ] `/security`: generic error, rate limit and keypad fallback.
- [ ] CSP smoke test for Camera, Media, Map, OAuth and WebSocket.
- [ ] Final anti-clipping matrix on the supported breakpoints.

## Package and documentation

- [x] The current version has a complete section, in English, in `CHANGELOG.md`.
- [x] The release notes for the current version are produced from `CHANGELOG.md` with verified content.
- [x] The update preview shows the release notes and the full comparison.
- [x] README consistent with the real scope.
- [x] Local installation instructions as the only distributed beta channel.
- [x] Update and rollback procedure.
- [x] Security and privacy page.
- [x] Public roadmap and declared limits.
- [x] Technical version number `0.1.0-beta.14`.
- [x] Readable version in the Settings page.
- [x] Reproducible release archive, file manifest and SHA-256 checksums.
- [x] Aggregated support diagnostics, free of secrets.
- [x] GPL-3.0 OSI licence, inherited from the upstream project.
- [ ] Commercial/Early Access terms.
- [x] Support and feedback channel with Issues, Discussions, private advisory and local diagnostics.
- [x] Real desktop/mobile screenshots in the README.
- [ ] Final video and landing page.

## Go/no-go

Do not publish if:

- an automated test is red;
- backup or restore expose secrets;
- a limited user can modify the dashboard;
- Alarm/Lock accept an invalid code;
- panel or OAuth have no recovery path;
- there is blocking clipping in the default layout;
- a documented rollback is not available.
