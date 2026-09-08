# Security beta checklist

Updated: 2026-08-03

Goal: manually verify the sensitive flows before distributing the beta. This checklist does not make the dashboard a certified security system; it serves to avoid obvious holes in the UX, in local storage, and in backups.

## Storage and backup

- [x] The JSON backup does not contain `hass_auth_tokens`.
- [x] The JSON backup does not contain manual Home Assistant tokens.
- [x] The JSON backup does not contain `alarmUnlockCode`, `alarmLocalExtraCode` or `lockCode`.
- [x] The JSON backup does not contain `ha.dashboard.secrets.widgetCodes.v1`.
- [x] The JSON backup does not contain `ha.dashboard.secrets.widgetCodes.v2`.
- [x] Restoring an old/dirty backup does not restore tokens, passkeys, local PINs or widget codes.
- [x] Configuration/role sharing does not contain tokens, passkeys, local PINs or widget codes.
- [x] A full reset removes the shared document and the history from Home Assistant; on the device that starts the reset it also deletes tokens, codes and local credentials, but only after the server confirmation.
- [x] A shared tombstone prevents the other devices from republishing stale caches after the reset; those devices delete layouts, drafts and secrets of the old cards but preserve HA credentials, passkeys and personal preferences.

Automated verification 2026-07-17:

- `src/services/configBackup.test.ts`
- `src/services/haUserConfigSync.test.ts`
- `src/services/dashboardStorage.test.ts`
- `src/services/widgetSecrets.test.ts`
- `src/services/dashboardRuntime.test.ts`

## Identity, permissions and runtime

- [x] Automated Owner/Admin/limited user/loading/offline/Demo matrix.
- [x] Real mode is fail-closed without a verified HA identity.
- [x] Autosave, administrative callbacks, Builder and catalog protected by the central capability.
- [x] Demo and Real layouts use separate storage.
- [x] Cards with a `mock` source cannot send services or API calls to HA.
- [x] Separate automatic states for technical reconnection, offline, re-authentication and voluntary disconnection.
- [x] Losing the WebSocket immediately makes the identity unavailable, blocks commands/autosave and keeps only the last real snapshot.
- [x] Manual revocation of the session verified: a new sign-in is required, the layout is preserved and there is no return to the initial setup.
- [x] Visually verify the blocking overlay and the short reconnection page after a new real revocation.
- [x] Manually verify connection loss during an edit session: Edit Mode closed, commands blocked and automatic reconnection successful.
- [x] Automatic `auth/current_user` revalidation every 15 seconds and on focus/visibility, with fail-closed decay of the memorized privileges.
- [x] Manually verify a role change during an edit session: privileges updated without a refresh, Edit Mode and Builder closed within the revalidation window.
- [x] Manually verify Owner on a real HA instance: Creator role recognized, administrative functions available and layout persisted correctly.
- [x] Manually verify an Admin who is not the Owner on a real HA instance: Edit Mode, Builder, catalog, reordering, layout saving, room management, backup and security configuration available.
- [x] Manually verify a limited user on a real HA instance: edits, autosave and administrative functions turn out to be blocked.
- [x] Visually re-check `/rooms` after the fix: adding devices, editing floors and room management must not appear.

Tests: `src/security/dashboardAccess.test.ts`, `src/security/mockSourcePolicy.test.ts`.

## Alarm card and contextual panel

Partial automated verification 2026-07-08:

- `src/utils/alarmSecurityPolicy.test.ts`
- `src/services/securityAuth.test.ts`
- `src/components/security/SecurityAuthModal.test.tsx`
- `src/components/widgets/AlarmCard.test.tsx`

- [x] A PIN different from the configured HA one is rejected locally with a generic error and without sending the service.

- [x] Arm home/away/night/vacation/custom bypass sends the correct service; card and panel align only with the state confirmed by HA.
- [x] Disarm requires authentication when configured.
- [x] With only the HA PIN configured, a different code is blocked and the correct one disarms the alarm.
- [x] If the local extra code is configured, the popup asks for the HA PIN + the extra code.
- [x] The local extra code is not sent to Home Assistant.
- [x] Device authentication is attempted before the keypad.
- [x] If device authentication is cancelled, fails or expires, the keypad appears.
- [x] The popup does not show "invalid code" before submission.
- [x] After too many attempts the rate limit kicks in and during the block no command is sent.
- [x] The SOS button appears only with the `TRIGGER` feature, requires an explicit danger confirmation and does not bypass the PIN/local code or the device confirmation. Automated coverage; the test on a real installation still remains to be carried out, and only in a safe environment.

## Lock card and contextual panel

- [x] Unlock via the slider requires authentication when configured; with `Device confirmation` disabled it opens the keypad directly.
- [x] A wrong Lock PIN is rejected locally with a generic error and without sending the service; the correct PIN performs the unlock.
- [x] Lock via the button stays fast, does not require authentication and stays consistent with the state confirmed by the entity.
- [ ] Open, if supported, sends the HA code only when necessary. Test postponed: the Lock entity used does not expose the latch.
- [ ] The lock code stays in the local secrets storage.
- [x] Battery and connection are shown only in the contextual panel when HA exposes real diagnostic attributes or entities of the same device; the card remains free of secondary telemetry.
- [ ] The `locking`, `unlocking`, `jammed`, `open`, `locked`, `unlocked` states stay readable.

## `/security` page

- [x] The standalone `ha.dashboard.security.alarmPin` PIN is deleted and is not exported.
- [x] The page reuses the configuration and secrets of the corresponding Alarm card.
- [x] The page does not show negative feedback before submission and uses a generic error after a failed attempt.
- [x] Rate limit and keypad fallback reuse the shared Alarm engine; device confirmation takes precedence when configured.
- [x] An HA entity without a code runs the command without creating a standalone local PIN.
- [x] The combined code is verified in the client and only the HA PIN is sent to the service.
- [x] The page stays fail-closed offline and does not simulate local states in real mode.
- [x] The final state is shown only after the confirmation received from Home Assistant states; a command without confirmation expires with a neutral message.
- [x] The Home, Away, Night, Vacation, Bypass and SOS modes derive from `supported_features`.

Tests: `src/pages/SecurityDashboard.test.jsx`, `src/components/security/SecurityAuthModal.test.tsx`, `src/utils/alarmSecurityPolicy.test.ts`, `tests/security-responsive.spec.cjs`.

## Connection and dynamic content

- [x] Single-use OAuth state, full comparison and 10-minute expiry.
- [x] OAuth return URL limited to the same origin.
- [x] Dangerous HA URLs, embedded credentials, query/fragment and public HTTP rejected.
- [x] Same-origin bridge with schema, request ID and WebSocket allowlist.
- [x] CSP without `unsafe-eval` and strict header templates documented.
- [x] Shared sanitizer for dynamic URLs.
- [ ] Manual smoke test of camera, media, maps, OAuth and WebSocket with the production headers.

Tests: `src/security/oauthState.test.ts`, `src/services/haLive.test.ts`, `src/hooks/useHaPanelBridgeConnection.test.ts`, `src/security/safeUrl.test.ts`, `src/security/cspPolicy.test.ts`.

## Current automated gate

Verification 2026-08-03:

- TypeScript: passed;
- unit tests: `548/548` across 142 files;
- build and bundle budget: passed, with weight warnings assigned to P6;
- production dependency audit: zero vulnerabilities and no active exception;
- targeted Playwright run for `/security` and consistency of the main routes: `6/6` scenarios passed, including viewports from 320 to 1024 px and light/dark themes.

### First panel setup

- [x] A new iframe is no longer automatically marked as setup completed.
- [x] In the panel too, the first access always starts from Welcome and the Demo/real Home choice.
- [x] The real Home choice shows the discovery loader before the confirmation or the manual fallback.
- [x] A token already visible in the embedded context does not skip Analysis, Layout and Organize.
- [x] The `panel` method stays selected across refreshes and subsequent steps.
- [x] The wizard navigations do not leave the `/local/.../index.html` document.
- [x] The embedded OAuth callback uses the real path of the document.

### Backup between isolated browsers

- [x] The Demo backup is exported from the first browser context and restored in the second.
- [x] The restore replaces only the Demo space and preserves storage foreign to the app.
- [x] OAuth tokens and widget codes injected in the source browser do not appear in the file.
- [x] The runtime of the destination browser stays Demo after the restore.
- [ ] Manually repeat the real flow on two devices before publication.

### React Router 8 and audit without exceptions

- [x] Minimum Node 22.22.0 runtime verified by `npm run verify`.
- [x] React and React DOM 19.2.8.
- [x] React Router 8.3.0 without `react-router-dom`.
- [x] The project uses only the declarative SPA mode.
- [x] An automated contract forbids Router Data, Framework and RSC APIs.
- [x] Any `moderate`, `high` or `critical` advisory blocks `npm run verify` without a whitelist.
- [x] `GHSA-qwww-vcr4-c8h2` resolved and the related exception removed.

Details and removal criteria: `docs/security-audit-exceptions.md`.

The automated gate does not replace the tests with real Home Assistant users, permissions, codes and devices listed above.

## Beta communication

- [x] The HA connection UI warns that the manual token, if remembered, lives in the browser.
- [x] The Alarm/Lock UI distinguishes temporary memory from explicit local persistence not protected by a vault.
- [x] The README declares that the beta is not a certified security system.
- [x] The README recommends the local installation with a same-origin panel to avoid tokens in the browser.

## Declared limits

The local rate limit and activity log are UX protections modifiable by the owner of the browser. They do not constitute a server-side barrier or an immutable audit. Those guarantees require a future Home Assistant integration/backend.
