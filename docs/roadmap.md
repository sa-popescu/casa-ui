# Casa UI roadmap

Updated: 2026-09-30

## Goal

Take Casa UI from advanced beta to a distributable, sellable product, keeping the current visual quality but making security, the Home Assistant connection, the responsive grid, persistence and command flows reliable.

The rule until the P0 gates are closed is: do not add new card families. First we consolidate the ones already present and the complete `/home` experience.

## Baseline of 14 July 2026

### Strengths already available

- ten main device families plus Members;
- responsive cards with variants determined also by the real space in pixels;
- dedicated contextual panels and controls based on Home Assistant capabilities;
- shared Glass components for modals, dropdowns, toggles, sliders and segmented controls;
- separate grids for each breakpoint, drag and drop, stacks and auto-sizing;
- modals with focus trap, Escape and focus restoration;
- backup, restore and sync that remove tokens, passkeys, PINs and widget codes;
- bridge for running inside Home Assistant without a manual token in the iframe;
- clean TypeScript and four green grid E2E tests.

### Verified state

| Check | Initial state |
| --- | --- |
| `npm run check` | Passes |
| `npm run test:e2e` | 4 tests out of 4 pass |
| `npm run test:unit` | 151 tests pass, 3 fail |
| `npm run audit` | No moderate/high vulnerabilities; 1 low on the esbuild dev server on Windows |
| Current build | main bundle about 2.58 MB; MapLibre about 1.06 MB; CSS about 588 KB |
| Worktree before the freeze | 43 modified files and 31 untracked files |

The three red unit tests concern:

- two Alarm expectations not updated after the migration of the selector to `radiogroup`;
- the duplication of the accessible command `Switch to color control` in the Light card.

## Product principles

1. A simulated state must never look like real data.
2. A command must always communicate submission, waiting, confirmation, error or rollback.
3. Home Assistant remains the final authority for identity, permissions and services.
4. Local device authentication is a quick confirmation, not a server-side barrier.
5. Every experience must work with mouse, touch and keyboard.
6. A card must not cut off content at any breakpoint or real width.
7. Every new feature must have tests proportionate to the risk.

## Executive checkpoint of 30 July 2026

### Summary state

| Block | State | What is missing |
| --- | --- | --- |
| P1 - Initial freeze | Completed and reconfirmed | The verified checkpoint `d6daded` collects security, onboarding, themes and dashboard refactoring subsequent to the baseline. |
| P2 - Release gate | Green without exceptions | Node 24.18 verified; TypeScript, 524 tests, build, budget, audit without vulnerabilities and 42 E2E pass. |
| P3 - Security | Technical implementation completed | Backup/restore between isolated browsers covered by E2E; close the postponed manual tests on a real installation and the beta checklist. |
| P4 - Command reliability | Completed for the available beta scope | The real hardware tests for advanced Climate, Cover and Vacuum remain. |
| P5 - Editor and grid | Completed for the beta scope | The three public variants, persistence, history and the final geometric testing are green; the further container-owned migrations remain suspended and do not block the beta. |
| P6 - Architecture and performance | Well under way | Secondary routes, Profile, Builder, contextual panels and rare overlays are loaded on demand; the Profile/Settings separation is completed and the hybrid panel has been eliminated. The grid orchestrators and the overall/CSS budget warnings remain. |
| P7 - Accessibility and design system | Completed for the beta baseline | Language and metadata, focus, primary touch targets, reduced motion, semantic contrast, live announcements and canvas/stack editing from the keyboard are covered; further reduction of arbitrary CSS continues as design system maintenance. |
| P8 - Casa UI | Under way | P8.1 Attention Center and P8.2 health-aware Devices inventory implemented; block P8.3 for refining navigation, notifications and Edit Mode added before the next release. |
| P9 - Distribution | In final progress | Integration and local install package, release workflow, README, licence and feedback center completed; final installation testing and the definitive commercial materials remain. |

### Verified technical gate

- `npm run check`: passed;
- unit tests: `612/612` across 152 files (July 2026; current figures under "Automated gate" below);
- Playwright E2E tests: `50/50` (July 2026; the suite was rewritten for the compact redesign, see "Automated gate");
- production build: passed;
- bundle budget: passed with warnings on CSS and overall size;
- `MainBoard.tsx`: 408,101 bytes and 11,020 lines, compared with the initial 554,089 bytes and 15,043 lines;
- the Babel warning above 500 KB on the source is eliminated;
- the first three P6 code splits reduce `Home` from about 1.86 MB / 505 KB gzip to 499 KB / 146 KB gzip; Builder and contextual panels form a separate chunk of about 363 KB / 85 KB gzip, while the guide, quick authentication and dashboard recovery are independent chunks loaded when needed. MapLibre remains about 1.06 MB, the JS entry about 0.91 MB and the global CSS about 0.57 MB before compression.
- minimum runtime fixed and verified at Node 22.22.0 in the project and in CI;
- React and React DOM updated to 19.2.8;
- React Router updated to 8.3.0, `react-router-dom` removed and declarative imports migrated to `react-router`;
- [GHSA-qwww-vcr4-c8h2](https://github.com/advisories/GHSA-qwww-vcr4-c8h2) resolved: the temporary whitelist and its deadline have been eliminated;
- `npm audit` reports no vulnerabilities and any future `moderate`, `high` or `critical` advisory blocks `npm run verify` without exceptions;
- the automated contract keeps forbidding the Router Data, Framework and RSC APIs.
- the application routes are defined by an immutable central registry: saved configurations, callbacks and navigation accept only known destinations;
- the Builder no longer allows the path to be modified; name, icon, order and visibility remain customizable;
- external, dangerous, duplicate or unknown paths are eliminated, while legacy presets are migrated onto the canonical paths.

### Critical path towards the sellable beta

1. Completed: verified Git checkpoint of the Node, React and React Router 8 migration (`c24bbd2`).
2. Completed: immutable application routes in configuration, migration, persistence and navigation callbacks.
3. Completed: the iframe/panel setup skips only the manual connection and keeps home confirmation, analysis, layout and organization.
4. Under way: documentation, `0.1.0-beta.5` package, backup/restore between isolated browsers and real panel testing completed; the postponed P3 hardware tests and the commercial preparation remain.
5. Completed for the beta: Greeting and weather refined; the complete notification center is postponed to after the beta and the essential feedback will use global snackbars.
6. Continue P6 with a reduction of the orchestrators and lazy loading of the secondary functions.
7. Completed: final P5 anti-clipping matrix on XS, SM, MD, XL and 2XL, Builder open, long texts and equivalent zoom levels.
8. Completed on 2026-08-06: P8.3 unified the desktop/mobile sidebar, notifications and the Edit Mode/catalog experience.
9. Prepare a first controlled distribution; Calendar, Map and Lists remain subsequent to the beta stabilization.

## Operational roadmap

### P1 - Freeze and checkpoint

State: completed on 2026-07-14 with the initial checkpoint of the `release/beta-0.1` branch.

Goal: create a recoverable base before the stabilization phase.

Actions:

- save this roadmap in the repository;
- create the `release/beta-0.1` branch;
- record the complete state of the current work in a single commit;
- do not fix the three already known tests in the freeze commit: the checkpoint must faithfully represent the baseline;
- verify that the worktree is clean after the commit.

Done when:

- the release branch exists;
- the checkpoint commit contains modified files, new files and the roadmap;
- `git status` shows no residual changes.

### P2 - Release gate fully green

Priority: P0, blocks the beta.

State: completed on 2026-07-14.

Actions:

- remove the duplicated color mode control in Light;
- update the Alarm tests to the accessible `radiogroup`/`radio` contract;
- bring `check`, unit, E2E, build and the release audit to green;
- add these commands to CI;
- fix or update the flagged esbuild dependency;
- introduce a bundle budget with a warning and a blocking limit.

Done when:

- zero failed tests;
- zero TypeScript errors;
- zero moderate/high vulnerabilities not accepted explicitly, in a limited and temporary way;
- build reproducible from CI.

Verified result:

- `npm run verify` passes locally in a single run;
- 38 unit test files and 154 tests out of 154 pass;
- 4 Playwright E2E scenarios out of 4 pass;
- npm audit: 0 vulnerabilities;
- Vite build completed and checked by a budget with a warning and a blocking threshold;
- GitHub Actions workflow added for TypeScript, unit, build, budget, audit and E2E;
- current weight: main JS 2.58 MB, MapLibre 1.06 MB, CSS 0.59 MB. The warnings remain tracked for the P6 code splitting work.

### P3 - Security and permissions

Priority: P0, blocks the commercial beta.

State: technical implementation completed. Gate reconfirmed on 2026-07-22 with `301/301` unit tests and the build passed. Fail-closed now also reacts to the real WebSocket events: connection loss, revoked authentication and voluntary disconnection have been separated. The HA identity is moreover revalidated every 15 seconds and on returning to the page, to intercept role changes that do not close the WebSocket. Non-Owner Admin and limited user have been verified on real HA; `/rooms` also hides the administrative entry points from the limited user, in addition to protecting callbacks and persistence. The Alarm flow also compares the configured HA PIN before submission and waits for the outcome of the service before closing the confirmation. The instances of Device confirmation now immediately synchronize enrollment and removal within the same page, without sharing the migrated credential between HA users. WebAuthn verification moreover has an application-level timeout and is aborted if the native prompt stays pending, allowing the fallback to the keypad even across re-renders of the panel. Sensitive Lock commands no longer silently retrieve the saved PIN: a configured code forces the shared gate for unlocking and opening. Lock battery and connection remain information belonging to the contextual panel only and are detected automatically from the attributes or the diagnostic entities of the same HA device. A family of isolated diagnostic Lock entities covers all the visual states even without compatible hardware. The postponed manual tests, which require a safe installation, remain mandatory before declaring P3 closed for the commercial beta.

`/security` update of 3 August 2026: the page now reuses the same Alarm contract as the card and the contextual panel. The modes derive from the HA features, device confirmation precedes the PIN when configured, the combined code stays local and only the HA PIN reaches the service. Offline, the flow is fail-closed; no final state is simulated in the client. SOS is available only with the `TRIGGER` feature, requires an explicit confirmation and goes through the same gate. The responsive grids are validated automatically from 320 to 1024 px.

Actions:

- allow edit mode, reset, restore and sensitive configuration only to authorized roles;
- use the Home Assistant user and permissions as the final authority;
- make the panel bridge the recommended installation method;
- keep OAuth as the main method for the external app and the manual token as an explicit fallback;
- document that local WebAuthn confirms the presence of the user but does not replace a server-side verification;
- do not save PINs/codes by default, or mark them clearly as local secrets not protected by a vault;
- add a Content Security Policy and review every dynamic URL or content;
- move any genuinely protective rate limit and the immutable audit to the HA/backend side;
- complete the manual Alarm, Lock and Security page checklist;
- add tests for wrong attempts, refresh, timeout, biometric cancellation and insufficient permissions.

Done when:

- an unauthorized user cannot enter edit mode or alter configurations;
- no sensitive data enters backups, sync, logs or UI messages;
- Alarm and Lock are tested with an admin user and a limited user;
- the documentation does not present the dashboard as a certified security system.

### P4 - Truth of the data and reliability of the commands

Priority: P0.

State: completed for the available beta scope. Automated gate reconfirmed on 2026-07-22 with `307/307` unit tests, `28/28` Playwright scenarios, type-check and production build passed. Testing on real HA verified Light, Switch, Media Player and physical connection loss; advanced Climate, Cover and Vacuum remain in the postponed hardware matrix for lack of compatible real entities. The shared state machine `connected / reconnecting / offline / reauth_required / disconnected_by_user` has a WebSocket and panel bridge watchdog, the last snapshot kept as stale data, a distinct recovery UI and a central block on commands when the real connection is not reliable. `useDeviceCommandCoordinator` handles `sending / awaiting_confirmation / confirmed / error / rollback`, timeouts, connection loss and the safe replacement of concurrent commands. The coordinator covers Light, Switch, Climate, Cover, Alarm, Lock, Media Player and Vacuum. Continuous adjustments separate the local preview from the confirmed value; momentary commands without an observable state, such as flash, track change, locate and PTZ, are confirmed explicitly by the response of the service. Media and Vacuum expose a discreet waiting feedback. Scene scripts keep their own execution observer, while scene services already use the explicit response of the service.

Demo/Real data audit completed on 2026-08-28: initial fixtures and the Demo catalog are centralized and are not loaded in the real runtime; a home without a layout or HA registries stays empty, Rooms does not invent rooms, old `mock` cards are migrated to the `ha` source and the local fallbacks of Climate, Alarm, Light, Camera, Cover and Vacuum are confined to the explicit Demo. Security marks only the demonstration events and Consumption clearly declares the parts still in preview. The autonomous reliability of Irrigation remains assigned to the post-beta block `Domus Core Irrigation` with an authoritative backend.

Actions:

- explicitly separate Demo mode and Real mode;
- do not inject mocks automatically when a real connection drops;
- show last update, stale state, offline and unavailable distinctly;
- add a heartbeat/watchdog to the WebSocket connection and to the panel bridge;
- create a shared `DeviceCommandCoordinator`;
- standardize the `idle -> sending -> awaiting confirmation -> confirmed/error/rollback` flow;
- prevent commands when the data or the connection are not reliable;
- apply consistent timeouts, confirmation through the new HA state and rollback to all cards.

Done when:

- no mock can be confused with a real entity;
- connection loss is detected and shown;
- every command has feedback and a verifiable result;
- timeouts do not leave a card in a false visual state.

### P5 - Editor, grid and persistence

Priority: P0/P1.

State: completed for the beta scope on 2026-07-28. The first three persistence and editor blocks were completed and tested manually between 2026-07-22 and 2026-07-23. Saving returns an explicit outcome, shows `Saving`, `Saved` or the specific error and prevents leaving the editor when the final write fails. The recovery baseline is created on entering Edit Mode, deleted after a regular exit and offered through a dialog after an interrupted session; Demo and Real snapshots are separate and excluded from backups and sync. The transactional history of up to 50 operations covers dragging, resizing, adding, removing, configuring and responsive overrides of cards and sections. HA live updates do not enter the history, continuous adjustments are merged, and accessible buttons and the `Ctrl/Cmd+Z`, `Ctrl+Y` and `Ctrl/Cmd+Shift+Z` shortcuts are available. Canvas and stacks receive an authoritative revision after undo/redo, preventing the runtime cache of the grid from deferring the visual update until the refresh. The fourth block introduces real measured previews without CSS transforms: on desktop `Auto`, `Desktop`, `Tablet`, `Portrait` and `Mobile` are available; on tablet only `Auto`, MD, SM and XS; on smartphones the selector is not shown and the effective layout is edited directly. The breakpoint displayed is always the same one configured by the Builder and modified through dragging. On desktop the preview, Undo, Redo and the save state share a single bottom bar; on tablet and smartphone the history stays at the top to avoid compression.

The final geometric testing covers XS, SM, MD, XL and 2XL, real opening of the Builder, long texts, multi-row stacks, changing the inner width without resizing the window and widths equivalent to browser zoom at 80%, 100%, 125% and 150%. The new test waits for the asynchronous stabilization of the reflow and fails if cards or sections stay outside the canvas. The `8/8` E2E tests dedicated to grid and stacks and the overall gate with `432/432` unit tests across 110 files and `32/32` E2E come out green. The further migrations to container queries remain intentionally paused and will be resumed after the first beta.

The fifth registry block was completed on 2026-07-23 for all the families: `Sensor`, `Light`, `Switch`, `Climate`, `Alarm`, `Lock`, `Cover`, `Camera`, `Media`, `Vacuum` and `Members`. Builder options and targets, default spans for each breakpoint, resolution of the variant by grid and in pixels, Sensor hysteresis, Light auto-expansion and skeleton identity all come from the card capability registry. Switch keeps the responsive compositions of Light without inheriting its automatic expansion; Climate and Alarm map the new Mini variant onto their safe compact composition; Lock and Cover keep the narrow targets specific to mobile; Camera, Media and Vacuum preserve the extra space required by previews, controls and maps. The registry is now exhaustive: adding a new `WidgetKind` without a capability generates a TypeScript error. The legacy resolver and the runtime fallbacks have been removed; the specific APIs used by the cards remain only as compatible wrappers over the same source. Type-check, the full unit suite and the production build come out passed.

The second phase began on 27 July 2026: every capability now exposes exactly three semantic variants `mini`, `standard` and `expanded`, used by the Builder for labels, targets and active state. The previous `compact` and `full` compositions temporarily remain internal densities: `compact` is absorbed by the appropriate public variant according to the family, while `full` corresponds to `expanded`. The skeletons still receive the effective internal composition, in order to show what the card will really render. The everyday format stays proportionate: Light and Switch keep 2x1, Lock 2x2 and mobile Cover 1x2; Light automatic expansion keeps working. The automated contract prevents a capability from exposing a set different from the three expected variants. Type-check, `396/396` unit tests, build, budget, audit policy and `29/29` E2E come out green.

The first step of the container-owned migration was completed on 27 July 2026 on the Sensor card. The view always renders the same slots and no longer receives a visual variant from React: composition, visible elements and orientation depend exclusively on the effective size of the container. The pixel resolver temporarily remains only to communicate the metrics to the Builder. An automated contract verifies the five horizontal and vertical thresholds, the presence of the size container and the absence of the old `data-sensor-variant` attribute. The four duplicated tests of the JS variants have been replaced by this architectural contract; this is why the count moves to `395/395` tests across 99 files without reducing coverage. Type-check, build, budget, audit policy and `29/29` E2E come out green.

Light is now container-owned as well: React no longer assigns it `compact`, `standard` or `full` to change its appearance. The five thresholds of the real size govern composition, controls, details, spacing and curvature of the surface. On/off state, brightness/RGB mode and availability of the details remain functional attributes independent of the geometry. Auto-expansion is not removed: the registry keeps deciding the off/on span, while the card decides on its own what to show in the space it receives. Selection and adaptive curvature have been moved onto the descendant surface, avoiding an attempt to redraw the query container itself. The same adjustment has been applied to Sensor. The new automated contract brings the gate to `397/397` unit tests across 100 files; build, budget, audit policy and `29/29` E2E are green.

Switch completes the first container-owned group. All the `data-switch-variant` visual prefixes have been eliminated: the real thresholds control arrangement, compact state, consumption, icon size and curvature. The cascade explicitly restores the Standard elements when the card exceeds the compact thresholds, avoiding unwanted visual inheritance. On/off state, pending and availability of consumption remain functional attributes. The registry confirms that Switch shares the geometric targets of Light without inheriting its auto-expansion. The automated contract brings the gate to `399/399` unit tests across 101 files; build, budget, audit policy and `29/29` E2E are green.

Post-beta: Greeting and `GreetingWeatherCard` remain in the queue of the container-owned migration. The title must keep using the global `dashboard-page-title` scale, identical across Home, Rooms, Security and the other routes: the height of the section must not reduce its size. Container queries will instead govern internal composition, number of rows in the summary, spacing and the transition of the weather between chip and forecast card according to the effective space. The migration will have to remove the visual decisions based on `useCardSize`, on the `compact` prop and on the `min-[996px]` viewport media query from the Greeting composition, keeping React responsible only for data and capabilities.

Next group after the pause: Climate and Alarm, which require a more cautious migration because of overlays, modal controls and minimum security requirements. Only after the anti-clipping testing of all the families will the legacy `compact/full` labels be removable from the internal resolvers and the skeletons as well.

Actions:

- eliminate clipping with the inspector open at 2XL, XL, MD, SM and XS;
- add viewport previews `Auto`, `Desktop`, `Tablet`, `Mobile` without accidentally changing the breakpoint being edited;
- test browser zoom at 80%, 100%, 125% and 150%;
- unify the card variant resolver and apply hysteresis to all the families;
- centralize constraints, minimum spans and compositions in a card capability registry;
- add undo/redo for moves, resizes, addition, removal and configuration changes;
- show `Saving`, `Saved` and any storage error;
- prevent `localStorage` from failing silently;
- introduce recovery snapshots and handling of conflicts between local/synchronized layouts.
- add an automated contract that forbids the return of JS visual resolvers, and geometric tests for XS, SM, MD, XL, Builder open and long texts.

Post-beta:

- migrate Greeting and Greeting+Weather to CSS container queries, keeping the global scale of the title unchanged;
- define thresholds for Greeting alone and unified that control the summary, overflow, spacing and weather presentation without depending on the viewport.

Done when:

- no card or stack is cut off;
- opening/closing the builder does not change the layout unexpectedly;
- every destructive operation is undoable or confirmed;
- a persistence error is visible to the user.

The Greeting composition based exclusively on its own container is a post-beta criterion and does not block this gate.

### P6 - Architecture and performance

Priority: P1.

Progress 27 July 2026:

- started the incremental refactoring of `MainBoard` without changing the UI contract;
- extracted navigation and route resolution into `mainBoardNavigation`;
- extracted the camera/PTZ/timeline/device context model into `mainBoardCameraModel`;
- extracted sensor metadata and history into `mainBoardSensorModel`;
- extracted shared pure utilities and Climate mocks;
- extracted capabilities, color mode normalization and the HA Light payload into `mainBoardLightModel`;
- introduced `useLightSwitchPendingController` for optimistic timers, reconciliation of HA confirmations, expiry and reset on disconnection;
- introduced `useLightSwitchCommands` for toggle, debounced brightness, color, color temperature, white, effects, flash, rollback and Demo fallback;
- introduced `useClimateCoverPendingController` for optimistic state, delayed Climate reconciliation, Cover position/slats, timeout and offline reset;
- introduced `useClimateCoverCommandTransport` to merge continuous Climate commands and to unify submission, confirmation and rollback of the Cover commands;
- extracted the model, capabilities, payload and command controller of Vacuum into `mainBoardVacuumModel` and `useVacuumCommands`;
- extracted the model and command controller of Media into `mainBoardMediaModel` and `useMediaCommands`;
- `MainBoard.tsx` reduced from 554,089 bytes / 15,043 lines to 400,423 bytes / 10,876 lines;
- eliminated the Babel deoptimization warning for the file above 500 KB;
- manual audit of the recent extractions completed: Media and Vacuum preserve coordination, HA confirmations, Demo fallback and timer cleanup; no regression in the order of the hooks;
- fixed the only regression found in `SettingsDashboard`, replacing a hardcoded white surface with the semantic theme token;
- type-check, `396/396` unit tests, build, bundle budget, audit policy and `29/29` E2E green;
- React Router 8.3.0 is active in declarative SPA mode; the RSC exception has been removed and the audit contains no whitelist;
- the Rollup warning about chunks above 500 KB remains open: the next step is to separate the command controllers, layout/persistence and to introduce real lazy loading.

Progress 28 July 2026:

- introduced local `React.lazy` boundaries for Consumption, Automations, App Gallery, Rooms, Security, Settings and the related Consumption editor;
- `ProfilePanel` no longer enters the initial graph of the Home and is imported only when the profile is actually opened;
- every secondary workspace uses its own local `Suspense` with `GlassLoader`, avoiding replacing the whole dashboard during loading;
- the Home chunk drops from about 1.86 MB to 1.33 MB raw and from about 505 KB to 370 KB gzip;
- the extracted routes produce independent chunks ranging between about 38 KB and 133 KB raw; Profile produces a chunk of about 66 KB raw;
- added an automated contract that prevents the return of static imports in `MainBoard`;
- added an E2E smoke test that opens Rooms, Security, Consumption, Automations, App Gallery, Settings and Profile on demand while keeping the dashboard shell;
- completed the second lazy boundary: `RightSidebarManager` is imported only on entering Edit Mode or opening the contextual panel of a card;
- a lightweight placeholder keeps the width and geometry of the desktop sidebar identical before first use; on mobile the loading shows only the loader without a container;
- Builder and contextual panels produce an autonomous chunk of about 363 KB raw / 85 KB gzip, while the Home chunk drops further to about 546 KB raw / 161 KB gzip;
- completed the third lazy boundary for the initial guide, quick Alarm/Lock authentication and dashboard recovery, now distributed in autonomous chunks of about 12.2 KB, 9.5 KB and 1.9 KB raw;
- the authentication modal keeps its mounting after first use, so the animated closing and the state of the PIN fallback are not interrupted by code splitting;
- introduced `DeferredGlassLoader`: waits shorter than 200 ms stay visually silent, while sensitive fallbacks block interaction immediately without showing spinners or scrims prematurely;
- desktop, mobile and keyboard preload workspaces and Profile on hover, first touch or focus; Edit Mode and contextual panels are anticipated as soon as the user shows the intention or selects a card;
- the Home chunk stays below the Rollup threshold of 500 KB at about 499 KB raw / 146 KB gzip; the cumulative improvement over the baseline is about 73% raw and 71% gzip;
- added placeholder tests, the lazy contract and E2E testing of Edit Mode and contextual panels;
- extended the lazy contract to the rare overlays and confirmed the smoke tests of the guide on desktop and mobile;
- `npm run verify` green with `449/449` unit tests across 116 files, build, budget, audit and `35/35` E2E.

Progress 29 July 2026:

- completed the new information architecture of Profile and Settings: personal and device preferences stay in the Profile, while home, access, connection and shared data belong to Settings;
- introduced a responsive tile-based Settings dashboard, with contextual previews and a Home section free of duplicated summaries;
- added the Entities catalog with search, filters by domain, availability and room, counts and pagination;
- introduced the shared components `GlassSearchFilterBar`, `GlassBottomSheet` and `NestedPageHeader`, reused by the nested experiences;
- unified the header of the secondary pages with back, title and description on the same line and a progressive transition during scrolling;
- the mobile bottom bar is now hidden on all the nested routes, even when navigation is handled internally by a Home Assistant iframe or panel;
- started the separation of the legacy administrative panel: the Home Assistant Connection is now an autonomous feature with local state limited to the draft/visibility of the token and the OAuth error;
- URL, token, persistence, connection state and actions remain controlled by the orchestrator and keep using the existing centralized policies;
- the Connection feature is loaded only when the related Settings section is opened and produces a dedicated chunk of about 5.7 KB raw / 2.1 KB gzip;
- added tests for the manual connection, a remembered token not re-inserted in clear text, the panel bridge and OAuth failure, plus a contract that preserves the lazy boundary;
- also completed the extraction of Data and backup: capability and sensitive gate are re-checked inside the feature before download, restore and reset, without relying on the visibility of the buttons alone;
- restore keeps the local confirmation before reading the file, while reset still requires the phrase `RESET`; errors and busy state stay confined to the module;
- the Data and backup feature produces a dedicated chunk of about 7.6 KB raw / 2.6 KB gzip and the legacy administrative chunk drops to about 61.8 KB raw / 19.1 KB gzip;
- `ProfilePanel.tsx` drops further to about 92.7 KB and 2,247 lines, compared with the about 124 KB and 2,871 lines before the refactoring;
- dedicated tests verify fail-closed for limited users, controlled download, restore confirmation and the `RESET` phrase; TypeScript, build and bundle budget stay green;
- completed the extraction of Home and access with autonomous subviews for members, temporary access and configuration sharing;
- member normalization and the role-scoped JSON contract have been moved into a pure model covered by tests; import/export re-check `edit_dashboard` inside the feature;
- while auditing the old guest flow it emerged that QR, nonce and expiry were only URL parameters without server verification or revocation: the generator and the `guest=1` parser have been removed and the beta explicitly shows the function as not yet available;
- temporary access will be reactivated only with credentials verifiable and revocable by Home Assistant or by a dedicated backend;
- `ProfilePanel.tsx` drops to about 40.7 KB and 971 lines; its chunk drops to about 26 KB raw / 7.5 KB gzip, while Home and access produces a dedicated chunk of about 13.1 KB raw / 4.5 KB gzip;
- production CSS reduced by about 3 KB thanks to the removal of the visual dependencies no longer needed in the legacy panel;
- dedicated tests cover member deduplication, roles, sharing payload, fail-closed, subviews and the absence of simulated guest access; TypeScript, build and budget stay green;
- the hybrid `ProfilePanel` container definitively eliminated: personal Profile uses `ModernProfilePage`, while the administrative functions alone use `SettingsManagementPanel`;
- created separate registries, shells, navigation and types for Profile and Settings, removing ambiguous dependencies and naming;
- the new Settings container measures about 8.8 KB and 287 lines, compared with the about 40.7 KB and 971 lines of the last legacy panel;
- the administrative chunk drops from about 26 KB raw / 7.5 KB gzip to about 11.6 KB raw / 3.7 KB gzip; Home/access, Connection and Data/backup remain independent chunks loaded only when needed;
- the unused QR dependency also removed from the beta: the function will come back after the beta only with verifiable credentials, revocation and server-side expiry;
- final testing: TypeScript, build, budget and audit green; `494/494` unit tests pass and all `36` E2E scenarios come out validated.

#### Profile page refactoring

State: completed on 29 July 2026. Personal profile and home administration no longer share a hybrid container.

Rationale: `ProfilePanel.tsx` concentrated about 124 KB and 2,871 lines, six sections (`Theme`, `Movements`, `Members`, `Security`, `Home Assistant`, `Configuration`), responsive navigation, account management, permissions, passkeys, connection, synchronization, backup and reset. The behavior was functional, but the concentration increased the risk of regressions and loaded unnecessary code when a single section was opened.

Result:

- introduced an authoritative registry for allowed sections, defaults, copy and icons of the Profile/Settings modes;
- extracted `ProfilePanelShell` and `ProfileSectionNavigation`, reducing `ProfilePanel.tsx` to about 113 KB and 2,644 lines;
- definitively separated identity and local preferences from the shared configuration of the home: the Profile no longer contains members, tokens, backups or reset;
- introduced `ModernProfilePage`, a responsive fullscreen route with identity, role, associated home, personal devices, presence, history, security and visual preferences of the current browser;
- kept device confirmation in the Profile because it is tied to the user and the browser, preserving WebAuthn, audit and the final authority of Home Assistant;
- kept the inline `System / Light / Dark` selector in the Profile; the colored themes are available through a row that opens a dedicated nested page;
- the visual preferences keep using the local storage of the device and do not modify the shared configuration of the home;
- added the destinations `Home and access`, `Connections` and `Data and backup` to Settings;
- moved the opening of member management from the Members card to `Settings > Home and access`;
- temporarily reused the existing administrative panel as a Settings detail, avoiding duplication and loss of functions;
- eliminated the remote avatar fallback from the new personal page, replaced by local initials;
- preserved the existing gates for permissions, passkeys, connection, backup, restore and reset;
- added unit tests of the personal page and E2E for desktop/mobile Profile and for the availability of the administrative functions in Settings;
- the personal Profile produces a dedicated chunk of about 17.3 KB raw / 5 KB gzip; the administrative panel of about 67.6 KB is loaded only by opening a Settings detail;
- testing completed with `453/453` unit tests, build and budget green; the full E2E suite stays green on `36/36` scenarios and the final delta for Profile/themes and lazy loading was re-run on `4/4` targeted scenarios.

Final intervention completed:

- removed the old `ProfilePanel` and replaced it with `SettingsManagementPanel`, dedicated exclusively to Home and access, Home Assistant and Data/backup;
- extracted `SettingsManagementShell`, `SettingsSectionNavigation` and `settingsManagementRegistry`, without personal sections or hybrid modes;
- moved the types of the personal history into `profileModels`, preventing Profile from depending on the Settings bundle;
- kept the capability checks and the sensitive gates inside the individual features, not only in the navigation;
- kept the Profile as a personal fullscreen route on every viewport and the list-detail only for the complex Settings;
- kept independent deferred loading for Home/access, Connection and Data/backup;
- added automated contracts for the lazy boundaries, fail-closed registry, navigation, deep links, viewport, permissions and sensitive actions;
- postponed the guest QR to after the beta with an explicit requirement of verifiable and revocable server-side authorization.

Done when:

- the old `ProfilePanel` no longer exists as a hybrid container and is replaced by Settings modules with a single responsibility;
- opening Profile does not load heavy sections that have not been visited;
- mobile, tablet and desktop share the same data and the same policies without divergent markup;
- connection, passkeys, backup, restore and reset keep the existing security gates;
- Profile and Settings do not expose duplicated entries.

Actions:

- progressively extract navigation, connection, commands, security, persistence and timeline from `MainBoard`;
- create separate providers or controllers for each responsibility;
- create adapters for each device type and a single card/capability/layout/skeleton registry;
- split `GridCanvas`, `StackGrid` and `RightSidebarManager` into smaller features;
- keep Profile and Settings in separate features and prevent the return of hybrid administrative containers;
- move Rooms, Security, Consumption, Automations, App Gallery, MapLibre and the secondary panels behind lazy loading;
- load histories and registries only when requested;
- measure render, memory and smoothness during dragging and frequent HA updates.

Done when:

- the initial Home does not load secondary functions;
- no orchestrator component concentrates thousands of lines and dozens of responsibilities;
- navigation and dragging stay smooth on mid-range tablets;
- the bundle fits within the agreed budget.

### P7 - Accessibility and design system

Priority: P1.

State: beta baseline completed on 2026-07-30 and multipage Light/Dark audit completed on 2026-08-03. The document declares the Italian language, an adaptive color scheme and browser colors consistent with Light/Dark. `MotionConfig` and the CSS fallback respect `prefers-reduced-motion` globally; visible focus, skip link, initial focus of the nested pages and focus return are unified. Modals, notifications and mobile drawers keep the focus inside the active container and make the closed controls inert. The main mobile commands and the shared primitives reach the 44 px touch target where space allows. Rooms, Security, Consumption, Automations, App Library, Settings and Profile now share the semantic chrome; their nested pages are also verified automatically in the two themes and within the limits of the mobile viewport. The immersive technical visualizations keep explicit dark surfaces, independent of the theme, to preserve the contrast of their own data. The full gate of 2026-08-03 passed type-check, dependency audit, build, budget, `541/541` unit tests and `46/46` Playwright scenarios.

The Builder is now usable without dragging as well: arrows to move and `Shift + arrows` to resize cards and sections in the canvas and in the stacks, with a live announcement of position, size or limit reached. Saving, notifications and editing feedback expose `status`/`alert` regions. An automated contract verifies language, metadata, reduced motion, skip link and keyboard support; a numeric audit blocks regressions below WCAG AA for primary, secondary and tertiary text on the Light/Dark canvases. The dedicated Playwright testing covers accessible names, focus, touch targets, drawers/notifications, keyboard editing and motion reduction.

Actions:

- [x] set the document language and metadata correctly;
- [x] guarantee touch targets of at least 44 px on the primary flows;
- [x] complete visible focus, focus order and focus return;
- [x] add keyboard reorder and resize in the builder;
- [x] announce saving, moving and the result of the commands to screen readers;
- [x] extend `prefers-reduced-motion` to the whole dashboard;
- [x] verify the contrast of the text tokens on the Light and Dark themes;
- [x] unify main and nested routes on semantic surfaces, texts and borders, with a dedicated Playwright test;
- [x] consolidate the global semantic tokens used by the shared components;
- [x] reuse common primitives for modals, bottom sheets, search/filters, nested headers, buttons and loading states.

Done when:

- the main flows are usable without a mouse;
- there are no duplicated accessible names or controls without a label;
- the themes pass the agreed contrast audit;
- the cards share the same visual language without avoidable CSS duplication.

#### P7.1 - Interface internationalization

Priority: P1 for the international growth following the first public beta.

State: infrastructure and first migration started on 2 September 2026. The supported languages are Italian, English and French. On first access Casa UI uses the language communicated by Home Assistant and, if that is not available or not supported, the browser one; Italian remains the final fallback. The Profile exposes only the available languages and an explicit choice is saved exclusively on the current device. There is no `Auto` entry: the automatic behavior operates only until the user makes a manual choice.

Rules:

- keep typed keys and complete catalogs for `it`, `en` and `fr`;
- do not translate names of entities, rooms, people, scenes and other content supplied by the user or by Home Assistant;
- format numbers, dates, times and units with `Intl` using the active language;
- apply the language change immediately without a refresh;
- keep the technical roadmap, internal checklists, audit notes and operational comments in Italian;
- do not save the language preference in the shared layout of the home or in the dashboard backups.

UI migration:

- [x] central provider, HA/browser detection, local persistence and dynamic `lang` attribute;
- [x] Profile selector with Italiano, English and Français;
- [x] Profile and main navigation shell;
- [x] onboarding, setup, organization and reconnection;
- [ ] Home, cards, Builder and contextual panels;
- [x] Rooms;
- [ ] Security, Consumption and App Gallery;
- [ ] Settings, support, notifications and error states;
- [ ] automated audit of the residual UI strings and visual testing across the three catalogs.

Essential beta checkpoint (2026-09-02): besides first access, the dynamic Home greeting, the notification center, the Undo/Redo bar, the saving states, the main Edit Mode actions and the French dialog of the Home Assistant integration are translated into the three languages. The incomplete entries above remain open until the migration of the cards and the advanced routes.

Minimum scope of the first multilingual release: `/home`, `/rooms` and `/settings` must be complete end-to-end, including nested pages, panels, popups, empty states and errors. The routes not yet supported must not show mixed interfaces: when the active language is not Italian they will use a localized "coming soon" page until their migration is finished.

Done when:

- no public route mixes different languages;
- all the keys exist in the three catalogs and the type-check prevents incomplete catalogs;
- explicit selection, HA language, browser fallback and Italian fallback are covered by tests;
- long English and French texts do not introduce clipping in the supported breakpoints.

### P8 - Casa UI layer

Priority: P1 after the stabilization.

State: under way since 2026-07-30. The first block `P8.1 - Attention Center` is implemented as a system function outside the configurable grid. The compact band appears only when there are items and does not modify the layout during Edit Mode; on mobile it opens a bottom sheet, while from desktop it shares the same floating glass side panel with the notifications, without resizing the canvas.

The typed engine analyzes only the states actually received from Home Assistant and considers leaks, smoke, gas, carbon monoxide, security problems, alarms, unlocked or jammed locks, prolonged openings, connectivity, low batteries and entities that are configured but absent/unavailable. Hidden or disabled entities are excluded. Mocks cannot generate real alerts: the Demo uses an isolated set, explicitly marked as a simulation. The `Check` actions open the related card or, for diagnostic problems, the device concerned, without sending HA services. Non-critical alerts can be postponed for an hour, until the evening or until the next day, or ignored until Home Assistant reports a new state; critical events always remain visible. The nested page `Settings > Alerts and attention`, protected by the administrative capabilities, contains only preferences, categories, thresholds and hidden items; Demo and the real home use separate storage.

`P8.2 - Devices` is integrated inside `Settings > Home`, avoiding a further main tile and a fourth copy of the same information. A shared model groups the Entity Registry and the Device Registry, and resolves battery, connectivity, signal, updates, availability, room, linked cards and last data update. The UI exposes a filterable inventory, a compact summary and a nested detail for each device. No percentage health score is invented and `last_updated` is presented as the last data update, not as the last physical contact. The Attention Center reuses the same model for battery and connectivity; updates are only reported in the device detail and remain installable exclusively from the System Updates Center.

#### P8.3 - Refinement of shell, notifications and editor

Priority: P1 before the next controlled distribution.

State: completed on 2026-08-06 for the beta scope. Navigation now uses a single canonical model for routes, icons and active state across desktop sidebar, drawer, bottom bar and panel/iframe installation. The profile uses a shared avatar with a deterministic fallback and the Home Assistant state no longer depends on random remote images. The existing notification center has become a single responsive panel with filters, counts, explicit reading, empty states and accessible compact rows; opening it no longer automatically marks every item as read. Typed persistence and selective integration of the Home Assistant notifications remain in the dedicated post-beta block.

Edit Mode exposes Catalog, history, save state and exit in a bar consistent with the breakpoint. On desktop the Catalog enters the preview bar; on mobile the controls share a single touch-friendly toolbar. The large floating button duplicated on the canvas has been eliminated. The catalog reuses the shared search, supports the search-only case and uses semantic surfaces and colors. Builder, toolbar and catalog keep respecting capabilities, the transactional draft and Home Assistant synchronization.

Testing: `npm run verify` green on 2026-08-06, including type-check, the complete unit suite, build, budget, dependency audit and `50/50` Playwright scenarios. Non-blocking warnings already tracked in P6 remain for the weight of the CSS and of the overall bundle.

1. **Left sidebar and mobile navigation**
   - unify hierarchy, spacing, active state, indicators and behavior across desktop, tablet, smartphone and panel iframe;
   - verify safe area, touch targets, drawer, bottom bar, labels, tooltips and transitions without duplicating the route configuration;
   - keep the chrome responsive and consistent with the Light/Dark themes and with the shared glass surfaces.
2. **Notifications and operational feedback**
   - fix presentation, priority, deduplication, read state and actions of the notifications already available;
   - clearly distinguish ephemeral snackbars, Attention Center, persistent notifications and security dialogs;
   - unify the responsive experience and prevent repeated, mock or technical messages from disturbing the Home.
3. **Edit Mode, toolbar and catalog**
   - reorganize the toolbar to make saving, undo/redo, breakpoint preview, catalog and exit obvious;
   - optimize the catalog for desktop and mobile, including search, filters, canvas/stack destination, empty states and confirmations;
   - verify that the Builder panel, the catalog and the bar do not compress or cover the canvas and that they stay consistent with permissions, drafts and HA synchronization.

Done when:

- navigation always communicates the active route and state on every installation and breakpoint;
- notifications and feedback have a single hierarchy that is understandable and free of redundancy;
- the whole Edit Mode flow, from opening to the final save, is clear and usable with touch, mouse and keyboard.

Functions:

1. Adaptive `Home Summary` with general state, weather and relevant actions.
2. `Attention Center` for open doors, leaks, low batteries, offline devices, security and consumption anomalies.
3. Unified home timeline with filters by room, person and device.
4. Quick undo of the recent actions and of the scenes.
5. [x] Health-aware `Devices` inventory with battery, connection, availability, firmware and configuration problems, without duplicating Entities, Attention Center or System.
6. Personal layouts and controlled publication by home, role, user and device profile, including wall tablets and guest mode.
7. Global search and command palette shared with the voice assistant.
8. Contextual `Create an automation from here` actions in the device panels.
9. Contextual suggestions based on time, presence and state, keeping privacy and local control.
10. Connecting new devices and sharing templates through secure QR codes, distinct from guest access.
11. Version history of the configuration with preview, comparison and administrative rollback.

Done when:

- the Home is not just a grid of controls, but communicates the priorities and the state of the home;
- the important information emerges without opening individual cards;
- personalization and suggestions remain explainable and can be turned off.

### P9 - Distribution and commercial support

Priority: P1/P2.

#### Identity gate and public presentation

State: public name chosen on 31 August 2026; local assets compliant with the Home Assistant 2026.3 policy. The centralized submission has been closed because it is no longer required for custom integrations.

Brand architecture:

- **Casa UI**: the current public product, dashboard and builder for Home Assistant;
- **Domus Core**: name reserved for the future server-side engine for scheduler, watchdog, automations and authoritative services;
- **Domus OS**: name reserved for a possible future autonomous ecosystem and not usable until the product really constitutes a complete operating platform.

- [x] definitive public name: **Casa UI**, faithful to the role of interface and builder without presenting the product as an operating system;
- initially keep `casaui` as the Home Assistant technical domain and storage namespace, even if the visual name changes, so as not to break existing installations, updates and configurations;
- [x] 256/512 px PNG icons completed in the package; the [verification submission](https://github.com/home-assistant/brands/pull/11076) confirmed that from Home Assistant 2026.3 custom integrations supply their own assets directly;
- [x] updated the GitHub name, description and topics used by the public repository card;
- [x] README completed with hero, responsive screenshots, badges, feature matrix and beta limits;
- run a final Light/Dark visual check on the main routes at 390, 820, 1180 and 1920 px;
- do not leave interactive controls without a real behavior: remove them or mark them clearly as `Coming soon`.

State: the support diagnostics can now be downloaded explicitly from `Settings > Advanced`. The report contains exclusively the application version, runtime mode, connection state, viewport and aggregate counts of registries, domains, widgets and Device Health. It does not read localStorage and does not include Home Assistant URLs, tokens, PINs, WebAuthn credentials, identifiers, names, rooms, coordinates or entity values. On 25 August 2026 the integration with a Config Flow, the `casaui.zip` package, dedicated validation and the GitHub Release publication workflow were added. The manual panel bridge remains only an internal legacy path.

The Automation Builder is live. What kept it behind a release flag was its transport: it wrote automations with a raw `fetch` against a token from browser storage, which does not exist in panel mode. Automation CRUD has no websocket command in Home Assistant, so the panel bridge gained a second, deliberately narrow channel, `ha-panel-call-rest`, allowed to reach `config/automation/config/<id>` with `GET`, `POST` and `DELETE` and nothing else. Both ends validate the same allow-list, the route is treated as administrative on both sides, and the parent advertises `automation_config` so an older panel file is reported rather than left to time out. The release flag, the availability placeholder and the disabled AI composer are gone.

Actions:

- [x] integration with automatic registration of panel and frontend;
- [x] reproducible release ZIP package and checksums;
- [x] GitHub README with screenshots, availability matrix and installation;
- [ ] testing of local installation, update and rollback on real HA;
- official app as a second future channel;
- landing page, table of installation methods and Security & Privacy page;
- changelog, versioning, update and rollback procedure;
- [x] native Support and feedback center, guided Issue Form, Discussions and private security reporting;
- [x] exportable diagnostics without secrets, names or states of the home;
- public matrix of supported cards, capabilities and limitations.

Done when:

- a new user can install, connect HA, create a dashboard and update the product by following the documentation;
- support can receive useful diagnostics without sensitive data;
- commercial promises and real compatibility coincide.

### Pre-beta block - Authoritative Home Assistant persistence across devices

State: promoted to a blocking pre-beta requirement on 4 August 2026. Completed: the
versioned shared document, the `DashboardConfigurationRepository` contract,
the `frontend/*_system_data` adapter, the local cache that holds no authority and the
load/autosave connection of `/home`. The real layout is marked as
saved only after the confirmation re-read from Home Assistant; Demo stays
isolated. Guided migration, shared configuration of Security/Rooms,
interactive conflicts and multi-device testing remain.

Update 25 August 2026: the `Full reset` is no longer limited to the browser.
With sensitive confirmation and the phrase `RESET`, it deletes first the history of the
revisions and then the shared document in the Home Assistant storage, verifies
both through a re-read and only afterwards cleans local cache, preferences and secrets.
During the operation a blocking screen communicates the progress; if
Home Assistant does not confirm the deletion, the local data stays intact and
the user receives an explicit error.

Update 25 August 2026: the reset also publishes a shared tombstone
before deleting layout and history. Every other client checks the
document and this marker together, both at startup and in the polling: if the configuration
is empty because of an intentional reset, it discards the cache, recovery, draft and secrets of
the old cards and returns to the welcome screen without republishing the obsolete layout. Home
Assistant tokens, device passkeys, theme and personal preferences of the
other clients stay local and are not deleted. The tombstone is closed
and verified on the server, then removed on a best-effort basis only after a
new confirmed configuration.

The current configuration already contains distinct sections, cards and layouts `2xl / xl / lg / md / sm / xs`, but is saved in the `localStorage` of the individual browser. The Mobile preview of the Builder correctly modifies `sm/xs`; automatic synchronization towards a different phone will arrive through a subsequent update.

Intervention:

- completed: `DashboardConfigurationRepository` with Home Assistant as the
  authority and `localStorage` used only as cache/restore;
- save on the server a versioned document containing the shared structure, root and stack layouts for all the breakpoints and the card overrides;
- from the desktop preview modify only the selected responsive branch, without creating a separate mobile dashboard;
- on the real device choose `2xl/xl/lg/md/sm/xs` automatically from the effective width of the canvas;
- use Home Assistant identity and permissions, revision, conflict checking and atomic updates;
- use the local layout as cache/offline and keep Demo separate;
- always exclude tokens, PINs, passkeys and widget codes;
- in the beta use the native Home Assistant frontend storage, protected by
  Admin/Owner identity and the panel bridge allowlist; consider a custom
  integration only for future advanced server functions;
- show an explicit migration when only the old local layout
  exists, without silent transfers or overwrites.

Done when:

- an `xs/sm` layout modified from desktop is loaded automatically by the smartphone on the same HA server;
- panel, Companion App and external client produce the same composition for each user, layout and revision;
- conflicts, offline and insufficient permissions do not cause silent loss of the changes;
- the synchronization does not contain local secrets.

### Post-beta update - Publication, recipients and configuration sharing

State: first two phases implemented on 5 August 2026. The history keeps the
current version and the four previous ones in a separate Home Assistant store,
sanitized and validated by the panel bridge as well. Every save secures
the previous revision; the rollback creates a new increasing revision and does not
overwrite the history. The page `Settings > Data and backup > Layout
versions` shows author, date, origin and structural summary of the changes. The
second phase keeps the single scope `Home` for the beta: the other clients
check the revision on focus, return to the foreground, page resumption,
return online and every 120 seconds, including on mobile browsers that suspend timers
in the background. A remote revision is applied directly and without a refresh
outside Edit Mode; during a draft it stays suspended, appears in the editor
bar and blocks any obsolete save. The user can keep
editing or explicitly discard the draft and apply the new version,
without triggering the emergency recovery. Every publication includes an
opaque client identifier: the client that saves recognizes and records its own
revision without showing it as a remote update, while the same user on
another device keeps receiving it normally. The verification after
the write also compares
content, author and timestamp, so a concurrent revision with the same
number is not considered confirmed. Publication by recipient, device
profiles and sharing through QR codes remain in the subsequent phases
of this block.

#### Publication model

Edit Mode remains a private session of the editor: drag, resize, configurations
and drafts must not be visible to the other clients. Only `Save and exit`
creates a new published and atomic revision.

Every revision will have to declare an explicit scope:

- `Home`: configuration shared with all the HA users authorized to see
  the dashboard;
- `Role or group`: variant intended, for example, for administrators, members or
  guests, only once there is a server-side authority actually able to apply
  the filter;
- `Selected users`: named overrides on top of the home layout;
- `Device profile`: wall tablet, desktop, phone or dedicated station,
  without confusing the device profile with the responsive breakpoints;
- `Only me on this device`: an explicit local preference, not presented
  as a shared configuration and always restorable.

For the first post-beta implementation, the `Home` scope remains the default. The
personal preferences are applied as a separate layer on top of the shared
base; they must not duplicate the whole document when storing an
override is enough. Anyone who is not among the recipients keeps seeing the last
authorized revision, without receiving an empty or partially filtered dashboard.

The publication will have to include:

- a summary of the changes and the recipients before saving;
- realtime update of the other clients after the server confirmation, with a
  discreet notice and without interrupting a device command in progress;
- the possibility of applying the new revision immediately or postponing it while
  the user is interacting;
- history of the revisions with author, date, scope, optional description,
  structural comparison and rollback;
- explicit handling of the conflict if two administrators modify the same
  revision;
- an audit free of entity states, PINs, tokens, passkeys and other secrets.

#### QR to connect a device

The pairing QR will not contain the layout, Home Assistant tokens or credentials.
It will contain only an opaque, single-use identifier with a short expiry that
allows the new client to locate the home and start the normal Home Assistant
authentication flow. After the sign-in, the server verifies identity and
permissions and returns the revision authorized for that profile.

The recommended flow is:

1. from an administrator client choose `Connect a device`;
2. choose the proposed profile, for example personal or wall tablet;
3. generate a single-use QR valid for a few minutes;
4. scan it from the new device and authenticate with Home Assistant;
5. show home, profile and permissions obtained before the final confirmation;
6. revoke the code automatically after use, expiry or cancellation.

#### QR to share a template

Sharing between different homes will be a separate and optional flow. The QR
will point to a temporary sanitized package containing only structure,
styles, card types and responsive layouts. Entity IDs, device IDs, private names,
rooms, coordinates, URLs, live states and secrets will not be included. The recipient
will see a preview and will use a wizard to map their own entities before
importing the template.

The QR is not suited to containing the whole configuration directly: the documents
can easily exceed its capacity and would become readable by anyone who
photographs the code. The payload will therefore have to live temporarily on Home
Assistant or on a dedicated service with encryption, expiry, revocation and single-use
download.

Related functions to evaluate in the same block:

- official templates and versioned personal templates;
- preview and diff before importing or publishing;
- assisted mapping of the entities by domain, device class, room and capability;
- `wall tablet` profile with limited controls and routes;
- duplication of a configuration as a new variant without altering
  the original;
- temporary handoff link to continue the configuration on another
  device;
- signed manual export as an offline alternative to the QR;
- quick rollback to the last stable revision.

Done when:

- a draft is never visible to the other users before publication;
- every client receives exclusively a revision within its own scope;
- revoking a user or device prevents new updates without
  deleting the revisions of the other recipients;
- no QR contains secrets or identifying data of the home in clear text;
- expired, revoked, reused or altered QR codes are rejected;
- import and publication always show preview, recipients and consequences;
- multi-user and multi-device tests cover publication, conflicts, revocation,
  restore and connection loss.

### Post-beta update - Guest access through verified QR

State: planned after the first public beta; the old QR based only on
URL parameters has been removed because it offered no real authorization.

The QR will contain exclusively an opaque and temporary link. It must
never include Home Assistant tokens, PINs, roles, permissions or other secrets
interpretable by the client.

Future intervention:

- creation allowed only to Owner/Admin and protected by the local confirmation
  for sensitive configurations;
- signed credential or single-use server-side session, verified by Home
  Assistant or by a dedicated backend;
- server-side controlled expiry, immediate revocation, rotation and the impossibility
  of extending the validity by modifying the URL;
- explicit scope for home, guest user, routes, entities and allowed services,
  keeping Home Assistant as the final authority for permissions;
- HTTPS mandatory outside the LAN and no secrets in URL, history,
  referrer, logs, backups or synchronization;
- server-side rate limit and audit for creation, use, refusal and revocation;
- clear screens for a QR that is expired, revoked, already used, offline or not
  recognized, without revealing the technical reason for the refusal.

Done when:

- a counterfeit, expired, reused or revoked QR does not allow any
  access;
- copying or altering the parameters of the link does not extend duration or permissions;
- every guest command is authorized again by the server;
- revocation is immediate and verifiable in the audit;
- automated and E2E tests cover creation, use, expiry, revocation, replay,
  offline and insufficient permissions.

### Priority post-beta update - Domus Core Irrigation

State: planned as the first structural intervention after the public beta.
The Irrigation UI, the shared configuration, the calendar, the consumption and the
supervised commands are available in the beta. Autonomous scheduling
is not yet presented as a reliable engine for unattended use:
the generated automations and the browser timers will be replaced by a single
authority resident in the Casa UI integration.

Planned architecture:

- add a Python `IrrigationManager` to the already installed integration,
  without requiring additional components, add-ons or YAML configuration;
- keep zones, programs, thresholds, pause state and active sessions in the
  versioned Home Assistant storage, leaving the browser as a cache only;
- schedule the cycles in the Home Assistant process and rebuild them after every
  restart, handling time zone and daylight saving changes;
- perform opening and closing through the official `valve` and
  `switch` services, verifying the state returned by the device;
- apply a server-side watchdog and an authoritative maximum limit to every
  manual or scheduled session;
- in case of a restart, an inconsistent session or a state that cannot be verified, close the
  configured valves and report the anomaly;
- make rain, sensor availability, soil humidity and temperature
  configurable fail-closed conditions, checked immediately before the start and
  during the cycle;
- prevent disallowed overlaps and prepare support for a main
  pump, hydraulic delays and a one/several simultaneous zones policy;
- register the HA actions `casaui.start_irrigation_zone`,
  `casaui.stop_irrigation_zone`, `casaui.stop_all_irrigation`,
  `casaui.pause_irrigation` and `casaui.resume_irrigation`;
- expose typed WebSocket commands for configuration, live state, timers,
  history and the push subscription of the UI;
- apply in the backend the Owner/Admin permissions for the configuration and the
  effective HA permissions for every command;
- migrate the current programs and detect the old `automation.irrigation_*`
  automations, preventing the simultaneous execution of the two
  engines;
- add diagnostics, Repairs and tests for HA restart, closed browser,
  offline sensors, timeout, rain during the cycle and valves without confirmation.

Done when:

- no operational timer depends on an open browser page;
- closing Casa UI or restarting Home Assistant cannot leave a valve
  open without a watchdog;
- scheduling, global pause and emergency stop are authoritative and
  shared across all the devices;
- configuration and state are confirmed by the backend and updated by push;
- old automations and the new scheduler cannot command the
  same zone together;
- the hardware testing matrix and the automated safety tests come out
  green before declaring unattended use reliable.

### Post-beta update - Domus Core Security

State: planned after the first public beta; it does not block the initial release.

The beta keeps using the `alarm_control_panel` entities and the Home
Assistant permissions as the effective authority. Casa UI is not presented as an
autonomous or certified alarm system and does not depend on Alarmo or on other
unofficial integrations to offer the current functions.

The future evolution foresees an always-active local engine, owned and
maintained by the project, distributed together with the frontend in a single
Casa UI installation. It will not be implemented in the browser alone and will not
require the user to install a custom integration separately.

Future intervention:

- create a persistent `Domus Core` for modes, zones, delays,
  temporary exclusions, alarm state and restoration after a restart;
- receive from Home Assistant the states and events of sensors, locks, sirens and
  other devices, keeping the state machine and the decisions in the Core;
- distribute frontend, Core, storage and HA connector in a single Home
  Assistant App for HA OS/Supervised and in a single container for HA
  Container;
- use Ingress, HA identity and minimum privileges, without manual tokens in the
  recommended configuration;
- handle connection loss with an explicit degraded state and
  full reconciliation on restoration, without simulating a protected home;
- keep PINs and secrets only on the Core side with hashing, rate limit, audit and
  sensitive sessions; do not put them in layouts, browser storage, backups or logs;
- verify restarts, timeouts, duplicated or out-of-order events, unavailable
  sensors, revocation of permissions and temporary exclusions;
- subject the engine to a threat model, security testing and external review
  before presenting it as a real protection function.

Declared limit: as long as the devices are read through Home
Assistant, the engine is independent in its logic but HA remains the transport of the
events. Complete independence would in future require direct access to the
hardware protocols and is not part of the first implementation.

Done when:

- the engine keeps working without an open browser page and recovers
  the state deterministically after a restart;
- the user installs a single Casa UI product without YAML or separate
  components;
- no sensitive command or secret depends on the frontend as an authority;
- disconnections, errors and missing data do not produce false protection
  states;
- documentation, tests and audit describe exactly the guarantees and limits of the
  system.

### Additional backlog - Cards, onboarding and navigation

Recorded on 23 July 2026.

#### New entities and cards

- **Calendar:** study the Home Assistant `calendar` domain, events, multiple calendars, time zones, recurrences, all-day events, permissions and supported services; design a responsive `CalendarCard` and its contextual panel without duplicating the functions already available in HA.
- **Map:** first define the behavior and the data sources of the card (people, device trackers, zones, home and any routes); establish privacy, live update, offline behavior, fallback, clustering and lazy loading of MapLibre before building the `MapCard`.
- **Shopping list and lists:** evaluate a card based on the HA `todo` entities for shopping list, reminders and shared lists; provide for reading, adding, completing, reordering and clear permission handling, avoiding a parallel local storage when HA can remain the authority.

These three cards come after the stabilization of the beta and require a capability registry, explicit mocks, faithful skeletons, responsive variants, a contextual panel, pending/rollback handling and automated tests.

#### Setup wizard with iframe/panel installation

State: completed on 27 July 2026.

Problem: when the app is loaded from an iframe or the panel bridge, the identity and the token can be recognized automatically and the setup wizard is skipped, showing the Home guide directly.

Required behavior:

- automatic authentication must skip only the manual connection step, not the whole setup;
- show a dedicated screen, for example: `We found a home on this server`;
- clearly indicate the account, server and initial summary available, without showing tokens or other secrets;
- allow confirming the detected home or changing the connection;
- after the confirmation check the shared storage first: a new home continues with analysis, layout choice and organization, while an existing Casa UI home uses the quick path;
- show the Home guide only after the setup is actually completed;
- distinguish first access, reconnection and an already configured installation, without reopening steps that are not relevant.

Result:

- removed the automatic completion based on presence inside an iframe alone;
- added the dedicated `We found your home` phase, with server, entities and rooms detected by the bridge;
- the `panel` or `direct` connection method is kept during scan, layout, organization and refresh;
- a token already visible in the iframe is no longer enough to skip the first setup;
- an already configured real dashboard, on the other hand, keeps opening without replaying the onboarding;
- the bridge feeds analysis and organization directly without requiring a manual token;
- the explicit choice to configure another server always remains available;
- an E2E test in an iframe covers detection, confirmation, analysis and arrival at the layout choice.

Update 26 August 2026: a client with a new origin as well, for example
`localhost` during development, now queries the shared configuration immediately
after authentication. If it finds a valid Casa UI document it shows revision,
date, sections and cards, then allows the home to be inherited directly without
repeating layout and organization. An absent response starts the complete setup;
a response that cannot be verified or is not valid instead blocks the path, to avoid
the accidental replacement of existing data.

Priority: P1 before the distribution of the panel bridge.

#### Layout choice at the end of the initial guide

State: planned on 27 July 2026.

At the end of the Home guide show a final, simple and unambiguous choice:

- `Keep this dashboard`: keeps the cards and the sections used during the guided demonstration;
- `Start from an empty canvas`: intentionally saves a layout without cards and sections, without triggering the initial template again on refresh;
- present a concise preview of the two alternatives and indicate that both can be modified later;
- keep the Demo layout and the real home layout separate;
- do not automatically transfer mock cards from the Demo to the real home;
- create a recovery copy before replacing a layout that may already have been modified;
- record the choice only once, but make an explicit command available in the settings to restore the initial template;
- cover keeping, empty canvas, refresh, route change and reopening the app with automated tests.

Technical note: the current loader interprets `empty sections + empty widgets` as an absence of configuration and restores `INITIAL_SECTIONS`/`INITIAL_WIDGETS`. Before offering the empty canvas it is therefore necessary to introduce an explicitly chosen template or a persistent marker that distinguishes `intentionally empty` from `missing/corrupted storage`.

#### Initial demonstration template

State: to be refined before the public beta.

- separate the demonstration content from the domain types, moving `INITIAL_WIDGETS` and `INITIAL_SECTIONS` into a dedicated and versioned module, for example `starterDashboardTemplate.ts`;
- define in that module the cards, mock entities, texts, sections and coordinates of the official mockup;
- save explicit layouts at least for `xl`, `md`, `sm` and `xs`, preventing the first impression from depending exclusively on the automatic reflow;
- use only declared mock entities and prevent them from producing Home Assistant calls;
- keep the template rich enough to show Sensor, Light, Climate, Camera and security, but without filling the canvas with repetitive controls;
- verify the guide mockup on desktop, tablet and mobile with E2E screenshots;
- make sure that future changes to the template apply only to new installations or after an explicit restore, without overwriting existing dashboards.

Approved guide mockup:

- top band with Greeting and weather summary;
- Scenes section immediately below, short and horizontal;
- first desktop device row: Climate `3x3`, Camera `4x3`, Sensor `2x3`, Lock `3x3`;
- second desktop row: Alarm `3x3`, Media `4x3`, Cover `3x3`, with a final `2x2` slot reserved for the Light added during the guide;
- any residual space below the Light usable only by a genuinely useful control, without adding a filler card;
- no Light already present before its guided step, to avoid duplication;
- tablet/mobile order: Greeting, Scenes, Climate, Camera, Sensor + Lock, Alarm, Media, Cover and finally Light;
- on `xs` the main cards take the full width when the controls require it, while Sensor and Lock can share a row if their pixel-safe contract allows it;
- the insertion point of the Light must be deterministic for every breakpoint and not left only to the first free space calculated at the time.

Data behavior:

- in Demo the mockup uses exclusively mock entities and always keeps the Demo indicator visible;
- in the guide following the real connection the mockup is a transient preview and must not present simulated data as Home Assistant states;
- by choosing `Keep this dashboard`, the structure is copied into the real layout and every slot is associated automatically only when a compatible and unambiguous Home Assistant match exists;
- the slots without a safe match become clearly indicated cards to be configured, without sending commands and without showing mock values;
- by choosing `Start from an empty canvas`, no card or entity of the preview is transferred.

Priority: P1 for the first access experience and the commercial presentation.

#### Greeting and weather

State: content, typography and the Greeting configuration panel refined on 28 July 2026. The container query migration of Greeting/GreetingWeather is intentionally post-beta.

- review the `GreetingCard` to separate greeting, home summary, suggestions and weather information, eliminating redundant content;
- review the weather section and evaluate an autonomous `WeatherCard`, leaving only a contextual summary in the Greeting;
- align both with the card registry, with the three future variants `mini / standard / expanded`, with the skeletons and with the container queries;
- make Greeting container-owned without altering the shared scale of the title: the container queries must control only composition, summary and presentation of the weather;

Priority: completed for the beta scope; container queries and advanced compositions will follow the first publication.

Greeting and weather result:

- the Greeting shows a stable and aggregated summary of the home, without repeating temperature, rain, Wi-Fi or values of the individual cards;
- removed the pseudo-random rotation of the subtitles;
- mock weather fallbacks are allowed exclusively in the Demo and in explicit mockups;
- a real dashboard without `weather.*` entities shows `Weather not configured`;
- if Home Assistant returns no forecast, card and panel show `Forecast not available` without inventing days, temperatures or rain probabilities;
- added tests dedicated to the Demo/Real separation, to the Greeting and to the unavailable weather states.

#### Weather contextual panel - advanced environmental modules

State: planned post-beta. The visual reference received on 28 August 2026 introduces a modular composition of compact environmental cards, to be reinterpreted with the Casa UI design system and not to be replicated as a static image.

Planned modules:

- hourly trend of the temperature, with curve, hours and values aligned without layout shifts;
- humidity with a soft visual level and an accessible textual classification;
- atmospheric pressure with a semicircular indicator and the value in `hPa`;
- UV index with a color band, the current position and the risk level expressed through text as well;
- wind with compass, cardinal direction, speed and the unit configured by Home Assistant;
- sunrise and sunset with a solar arc, local times and the position of the sun consistent with the current time.

Implementation rules:

- use exclusively real data available from `weather.*`, from the related `sensor.*` entities and from `sun.sun`; every unsupported module is hidden or shows an explicit not-configured state, without invented values;
- allow in the configuration panel the automatic association through the Device/Entity Registry and the manual selection of the missing sources only;
- keep a responsive hierarchy: temperature and solar arc can take the full width, while the square modules arrange themselves in an adaptive grid;
- use container queries for density, typography and amount of detail, avoiding variants that depend on the viewport breakpoint alone;
- respect the theme, contrast, `prefers-reduced-motion`, HA units, localization and the time formats of the user;
- make charts and indicators understandable without color as well, through labels, values and accessible descriptions;
- share the data model and the components with a future autonomous `WeatherCard`, avoiding duplication with the Greeting and the contextual panel;
- add faithful skeletons, loading/stale/offline states, Demo/Real tests and tests for partial capabilities.

Priority: P1 post-beta, after the stabilization of the first public distribution.

#### Post-beta notification center

State: postponed until after the first beta; it does not block the initial distribution.

For the beta:

- use a global snackbar component for ephemeral confirmations, warnings and operational errors;
- keep the messages short, deduplicated and with a consistent duration, allowing manual dismissal;
- use explicit dialogs, not snackbars, for security, authentication, data loss and destructive actions;
- do not present mock or fallback notifications as real Home Assistant events;
- do not save tokens, PINs, sensitive payloads or complete diagnostics in the messages.

Post-beta:

- replace the current in-memory collection with a typed model for origin, severity, entity, action and read state;
- unify desktop and mobile in a single responsive notification center;
- integrate the Home Assistant persistent notifications selectively, avoiding turning every state change into a notification;
- add hierarchy, temporal grouping, deduplication, filters, contextual actions and a link to the card or route of origin;
- add controlled local persistence, full accessibility and dedicated tests.

#### Unmodifiable routes

State: completed on 27 July 2026.

- remove from the UI and from the configuration the possibility of modifying application paths and routes;
- keep the system routes defined by the product and validated by a central registry;
- allow customization of title, icon, visibility and order of the entries only where provided for, without changing the path;
- safely ignore and migrate any custom routes already saved;
- protect callbacks, import, restore and persistence as well: hiding the control is not enough;
- add tests for dangerous, duplicated, external or unrecognized paths.

Result:

- introduced the central registry of the six application destinations;
- loading from storage always restores the canonical path and migrates the legacy presets;
- unknown and duplicated entries are eliminated before entering the React state or the persistence;
- the navigation callback refuses unregistered destinations even when invoked directly;
- the Builder shows the destination as an unmodifiable system datum;
- name, icon, order and visibility stay separate from the path;
- automated tests cover external URLs, dangerous schemes, duplicates, unknown routes, migration and attempts at direct modification.

Priority: P1 before the commercial beta.

Done when:

- iframe and panel bridge complete the setup without asking for the token again and without skipping analysis/layout/organization;
- at the end of the guide the user can keep the template shown or start from an intentionally empty canvas;
- the initial mockup has a versioned, responsive template separate from the real layout already saved;
- Greeting and weather have clear responsibilities; the essential beta feedback uses snackbars and the complete notification center stays explicitly post-beta;
- no user configuration can modify or introduce application routes;
- Calendar, Map and Lists have an approved technical specification before the implementation.

### Compact redesign

State: implemented on 2026-09-28 on `feat/compact-redesign`, waiting for the
check on the real installation.

Done:

- palette, Geist, radii and spacing tokens, and the compact primitives (tile,
  section header, status chip, switch, segmented control, detail sheet);
- the shell: sidebar, rail and tab bar from the same route list, with the baby
  monitor one tap away and one Activity inbox for attention and history;
- Home generated from Home Assistant areas, with simple editing in place and
  the full card settings still reachable for one card;
- device details in the detail sheet, the profile folded into Settings, and
  the other pages redrawn with solid surfaces through the compact skin.

Still open:

- delete the retired shell and builder components once the new shell has been
  used for a while (LeftSidebar, MobileSidebarDrawer, BottomBarNav,
  DashboardSidebarPlaceholder, GridCanvas and its builder chrome,
  FavoritesDrawer, DynamicNotchVoice, HaCameraCard, HaMetricCard) together with
  their tests;
- rewrite the welcome tour, which pointed at the canvas builder;
- move the older pages from the skin to the compact primitives one by one.

### Automated gate

State: first part of phase 2 done on 2026-09-30.

- `.github/workflows/verify.yml` runs on every push and pull request with the
  Node version from `.nvmrc`: one job runs `npm run verify`, a second one
  installs Chromium and runs `npm run test:e2e`; `hassfest.yml` is unchanged;
- the Playwright suite runs Casa UI inside `dev-harness.html` against a small,
  invented home committed as `tests/fixtures/sample-home.json`, so it needs no
  Home Assistant and no personal data; a unit contract fails early when the
  layout storage version moves past the fixture;
- `MainBoard.tsx` has a smoke test (fake Home Assistant behind the panel
  bridge) covering Home from the registries, navigation to Rooms, Media,
  Security and Settings, a tile command, the detail sheet and the offline state,
  as the safety net for splitting it into hooks.

Verified on 2026-09-30:

- unit tests: `1603/1603` across 243 files;
- Playwright: `48` passed, `13` skipped, none failed; the skipped ones test
  removed features (Demo mode, the canvas Builder, the Attention Center, the
  coming-soon apps) or are quarantined with a reason, and are candidates for
  deletion;
- ESLint is not in the gate yet.

### Testing layers

State: the third layer was added on 2026-09-30 (step 1 of the "PRO" plan).

Casa UI is tested at three levels, each catching what the one before cannot:

1. Unit tests (`npm run test:unit`, Vitest, `src/**/*.test.*`): models,
   hooks and components in jsdom, with Home Assistant faked at the function
   level. Fast, part of `npm run verify` on every push.
2. Harness e2e (`npm run test:e2e`, Playwright, `tests/*.spec.cjs`): the real
   app in Chromium inside `dev-harness.html`, which runs the real panel bridge
   from `docs/home-assistant-panel-bridge.md` with a fake `hass` answering from
   `tests/fixtures/sample-home.json`. It checks screens, navigation and
   commands at phone, tablet and desktop widths, but the Python integration,
   Home Assistant's frontend and its websocket are all stand-ins. Runs on
   every push (`verify.yml`).
3. Real Home Assistant e2e (`.github/workflows/real-ha-e2e.yml`,
   `tests/real-ha/`): the official Home Assistant container (pinned, 2026.9.4)
   with the `demo` integration and Romanian as the server language, Casa UI
   staged by `scripts/stage-integration.sh` exactly as a deploy installs it,
   onboarded and configured through the REST and websocket APIs by
   `tests/real-ha/provision.cjs`. Playwright then opens `/casaui` signed in as
   the owner and checks that the panel serves this build, Home is generated
   from demo devices, a tile switches a demo light in Home Assistant, the
   detail sheet opens, Rooms, Media, Settings and TV render, the app follows
   the server language while the browser is en-US, the `casaui/*` websocket
   commands answer both through the bridge and directly, and the app logs no
   error in the browser. The job also fails on any error from Casa UI in the
   Home Assistant log. It runs nightly, on pull requests to `main`, on
   changes to the suite itself and by hand (workflow_dispatch, with an
   optional Home Assistant version), and needs Docker, so it only runs in
   GitHub Actions.

Running layer 3 without Docker: `CASAUI_E2E_TARGET=harness npx playwright test
--config tests/real-ha/playwright.config.cjs` runs the same specs against the
dev harness (the checks that need the real integration are skipped), and
`node --test tests/real-ha/support/*.test.cjs` covers the suite's helpers. When
a check fails in CI, the artifact holds the Playwright report with screenshots
and traces, and the whole Home Assistant log; a browser error that is expected
there and says nothing about Casa UI goes into `KNOWN_BENIGN` in
`tests/real-ha/support/appErrors.cjs`, with its reason.

### Language catalogs loaded per language

State: done on 2026-09-30 (phase 4).

- the catalogs are still written one module per feature under `src/i18n/`,
  with all four languages side by side, and `TranslationKey` still comes from
  them at compile time; nothing changes for whoever edits a string;
- the build no longer bundles them: `localeCatalogsPlugin` in `vite.config.ts`
  evaluates `src/i18n/translations.ts` and serves each language as its own
  lazy chunk (`locale-it`, `locale-en`, `locale-fr`, `locale-ro`); the entry
  keeps only the error screen strings;
- `main.tsx` loads the starting language (the device choice, else the
  browser's) before the first render, so no key ever shows; if Home Assistant
  chose another language last time, that one is fetched alongside, so the
  panel switches to it as soon as it reports it;
- a language change keeps the current language on screen until the next one
  has arrived; `translateForLocale` stays synchronous for services and models
  outside React, and answers in the language on screen when asked for one this
  page never loaded;
- a failed download at start goes to the error boundary, which reloads once
  when the cause is a stale build, as it does for a lazy route.

Measured on the production build (raw / gzip):

- entry chunk: 1.31 MB / 339 kB before, 0.54 MB / 169 kB after;
- one language: 0.18-0.20 MB / 45-50 kB, fetched on demand;
- what a session downloads before the first render, JS only: 1.31 MB / 339 kB
  before, about 0.73 MB / 216 kB after;
- total JS + CSS: unchanged at about 5.15 MB, since all four languages still
  ship; `scripts/check-bundle-budget.mjs` now has a limit for the entry chunk
  (0.7 MB warning, 0.9 MB blocking), a per-chunk limit of 1.0 / 1.3 MB instead
  of 2.5 / 2.9 MB, and a total limit of 5.4 / 6.0 MB instead of 5.4 / 6.6 MB.

Still open: the onboarding catalog (`onboardingTranslations.ts`, about 40 kB for
the four languages) is still in the entry chunk, and the rooms catalog is in the
Rooms chunk; both keep their own lookup and could move to the same mechanism.

### Entity store, registries and the MainBoard split

State: done on 2026-09-30 (phase 2).

Home Assistant's states no longer live in React state:

- `src/services/haEntityStore.ts` is an external store read with
  `useSyncExternalStore`. It keeps what Home Assistant reported (the raw layer,
  which commands confirm against) and a view with the commands in flight and
  their feedback laid over it. An entity that did not change keeps its object,
  so a reading on one sensor re-renders only what shows that sensor;
- both transports (`useHaPanelBridgeConnection`, `useHaLiveConnection`) write
  into their own store, and `HaDataProvider` (`src/context/HaDataContext.tsx`)
  hands the active one to the screens. Components read it with `useEntity`,
  `useEntities`, `useEntityStates(selector)` and `useHaStates`
  (`src/hooks/useHaEntities.ts`); the render counts are pinned by
  `useHaEntities.test.tsx`;
- the pages that need the whole map (Rooms, Media, Security, Settings, the
  sheets) subscribe through `WithHaStates`, so the shell around them does not
  render on a state change; Home reads only its cards' entities through
  `selectHomeStates`;
- the command hooks read the store when a command runs instead of closing over
  a map, and the pending controllers reconcile on `subscribeRaw`.

The registries (entity, device, area, label, floor) come from one service,
`src/services/haRegistryService.ts`: each kind loads once, when a screen first
asks for it (`useHaRegistries`), and reloads after its `*_registry_updated`
event. The live websocket subscribes to those events directly; the panel
bridge forwards them from protocol 7 (capability `registry_events`, an exact
allow-list of the five events, batched every 500 ms, see
`docs/home-assistant-panel-bridge.md`). A five-minute poll, and a refresh when
the page comes back, remain only as a fallback for older parents. The panel
script needs to be refreshed on the installation to get protocol 7.

The demo state is gone: `useDashboardState` (1,483 lines, with its invented
weather, forecasts and user name) was deleted. `useWeatherForecast` reads the
real weather entity and reports `unavailable` without one and `offline`
without Home Assistant.

`MainBoard.tsx` went from 8,617 to 435 lines. `MainBoard` connects to Home
Assistant (`useHaConnection`) and provides the store; `MainBoardShell` inside
it wires hooks and components that each live in
`src/components/dashboard/mainboard/`, none over 400 lines:

- connection and access: `useHaConnection`, `useAdminGuards` (the guarded
  service, API and REST calls), `useOAuthFlow`, `useHaServiceRegistry`;
- layout and editing: `useBoardEditing` over `useDashboardLayoutState`,
  `useDashboardPersistence`, `useEditorSession`, `useEditorSessionActions`,
  `useLayoutMutations`, `useWidgetLiveSync` and `useFavoriteGridProjection`,
  with the grid rules in `widgetGridRules.ts`, `widgetGridLayout.ts` and
  `widgetGridGeometry.ts`;
- commands: `useDeviceCommands` composes the light, fan, climate, cover,
  vacuum, media, camera and security hooks; the security flow is split into
  `useAlarmCommands` and `useLockCommands`, moved unchanged, with the keypad
  state in `useSecurityQuickAuthState`; `entityOverlay.ts` builds what the
  store lays over the states;
- navigation and shell: `useShellNavigation`, `useCompactNavItems`,
  `useActivityInbox`, `useMainGuides`, `homeHeading.ts`, `ShellLayers.tsx`;
- people and activity: `useProfileMembers`, `useProfileMovement`,
  `useActivityFeeds`, `useSensorHistory`, `useDetailSelection`;
- pages and overlays: `MainBoardRoutes` with `ProfileRoute`, `SecurityRoute`
  and `SettingsRoute`, `MainBoardSheets`, `EditSessionDialogs`,
  `SecurityQuickAuthLayer`; the lazy loaders are all in
  `mainBoardWorkspaces.tsx`, and `mainBoardLazyBoundaries.test.ts` now fails
  when any board file imports a lazy page statically.

Fixed along the way: the layout overrides were written to a module-level
global during render (`setActiveWidgetTypeLayoutOverrides`, now removed with
the span proxies that read it), and the guarded API call was missing `t` in
its dependencies. The panel bridge now translates its messages through a ref,
so the language catalog arriving after the first paint no longer rejects the
requests in flight.

Still open:

- a light that turns on still grows its card in the saved layout, which can
  reorder compact Home tiles; decide whether the compact Home should ignore
  that growth;
- the `__dashboard_pending_*` attributes the overlay writes are read only for
  the lock; the others could go;
- onboarding still fetches the registries once on its own, outside the
  service.

## Gate for the sellable beta

The beta can be distributed commercially when all these points are satisfied:

- P2, P3 and P4 completed;
- no red test;
- no high/critical vulnerability and no moderate one not explicitly accepted;
- Alarm and Lock verified manually and automatically;
- unmistakable Demo mode;
- no known clipping in the supported breakpoints;
- backup and restore verified on at least two browsers/devices;
- installation and update documented;
- clear disclaimer: the product is not a certified security system.

## Order of execution

1. Freeze and checkpoint.
2. Fully green pipeline.
3. Security and permissions.
4. Truth of the data and command coordinator.
5. Editor, grid and persistence.
6. Architecture, performance and accessibility.
7. Fixing the iframe/panel onboarding, unmodifiable routes and Greeting/weather refinement; essential snackbars in the beta and the complete notification center post-beta.
8. Casa UI functions.
9. Distribution and commercial growth.
10. Calendar, Map and Lists after the technical specification and the beta stabilization.
