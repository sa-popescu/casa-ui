# Architecture notes

How the main parts of Casa UI fit together, for whoever works on the code. The
user documentation starts at the [README](../README.md), and the
[documentation index](README.md) lists everything else.

## The parts

- `custom_components/casaui/`: the Home Assistant integration. It serves the
  built frontend under `/casaui_static`, registers the sidebar panel, keeps the
  shared documents (layout, archive, app configurations) in `.storage/casaui_*`
  and adds the `casaui/*` websocket commands (radio, music, TV, house modes,
  notifications, client error reports).
- `docs/home-assistant-panel-bridge.md`: the panel script Home Assistant loads
  in its own page. It creates the iframe with the app and passes messages
  between the two, checking each one against an allow-list. The build copies it
  out of that document as `ha-dashboard-builder-panel.js`.
- `src/`: the React app inside the iframe. It never holds a Home Assistant
  token: everything goes through the panel bridge with the signed-in user's
  session.
- `src/compact/equipment/profiles/`: the appliance profiles, data that say how
  to recognise each kind of appliance and how its page looks, and the engine
  that reads them ([Appliance profiles](appliance-profiles.md)).

## File size

A file is one thing to read in one sitting. ESLint's `max-lines` holds every
source file to 400 lines of code (blank lines and comments do not count;
tests and fixtures are exempt). A page or a hook that grows is put together
from small files beside it: one component per file, state in hooks, logic
in plain modules with their own tests, the original left as the
composition. No source file is exempt: the ones that were over the limit
when the rule came have all been split.

## The connection to Home Assistant

Casa UI runs in one of three ways, and `src/services/runtimeMode.ts` is the one
place that says which: `panel` (inside a frame), `standalone` (a page of its
own under `/casaui_app` on Home Assistant's address: the installed app) or
`external` (any other page of its own, the dev server for one). A frame always
wins over the address.

A connection is one of two transports with one contract,
`src/services/haTransport.ts`:

- `panel`, `useHaPanelBridgeConnection`: the parent page's session, through the
  bridge. Used whenever the parent page answers;
- `direct`, `useHaLiveConnection`: a websocket the page opens itself, with a
  pasted token or a session from a sign-in.

The hooks hold the connection itself. What is not connection sits beside
them in `src/services`: the shapes of the bridge's messages
(`panelBridgePayloads.ts`), the areas (`haAreas.ts`), and the turning of Home
Assistant's states into the records the cards read (`haEntityMapping.ts`,
`haAttributeReaders.ts`). `haLive.ts` keeps the stored session, the sign-in,
the address checks and the connection record, and nothing else.

Each says what it can do (`capabilities`: registry events, the automation REST
channel, signed paths for the camera and the radio, Home Assistant's shell
around the app), and the board asks that instead of asking where it runs.

What leaves the app is the same in both. The direct transport passes every
`callApi`, `callService` and `callRest` through the validators the bridge hook
uses (`validatePanelApiMessage`, `validatePanelServiceRequest`,
`validatePanelRestRequest`, with the list of allowed messages, in
`src/services/panelBridgeAllowList.ts`) before anything reaches its socket; its own
messages (the entity subscription, registry events, the area list, the ping)
are the written exception. A refused command is an `Error` with Home
Assistant's message and code on both, a request waits 15 seconds on both, and
states pass the same two rules before they reach the store. Three tests hold
this together: `panelBridgeAllowList.test.ts` (the panel script's list and the
app's are the same set), `directTransportAllowList.test.ts` (sample messages
sent through the direct hook, with its socket watched) and the
`panelBridge*.test.ts` tables.

Inside a frame the session in the browser's storage is never the frame's: it
belongs to the page around it or to the standalone page on the same address.
There the app does not read it, connect with it, replace it or delete it, and
starts and finishes no sign-in. `scripts/token-surface-contract.mjs` names the
only files that may touch a stored session, a pasted token, a sign-in, the
library's session objects, an `Authorization` header or a signed path, each
with its reason, and `tokenSurfaceContract.test.ts` fails when another file
does, or when a named file no longer does.

## The installed app

At `/casaui_app/` Casa UI is an app of its own (`src/standalone/`): its own
manifest (`public/app.webmanifest`, scope `/casaui_app/`), icons and a
service worker (`public/sw.js`) that keeps the app's files for starting
offline and never touches `/api`, `/auth` or anything outside its scope.
Without a session `StandaloneGate` shows Casa UI's own sign-in, which runs
Home Assistant's login flow (`/auth/login_flow`, then `/auth/token`) from
`src/services/haLoginFlow.ts`, so Home Assistant's login page never shows.
The session is stored where the direct transport reads it, and when it goes
(sign out, or refused) the sign-in comes back. Pages change without changing
the address, as in the panel, and any other path under `/casaui_app/` is
answered with the app, so a reload never lands on Home Assistant.

On a hostname named in the option `app_hostnames`
(`custom_components/casaui/app_host.py`) a middleware sends every top-level
page load that is not the app's own, the API or the sign-in endpoints to
`/casaui_app/`, so Home Assistant's pages and login never show there; frames
pass, for Casa UI's fallback pages. aiohttp takes a middleware only before
the server starts, so it is added once per start and reads the names at each
request.

## Testing layers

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

The integration's Python has tests of its own beside these three, in two
layers under `tests/python`:

- plain (`tests/python/plain`): the modules that import no Home Assistant
  code (the shared documents, the house modes, the notification rules and
  their engine, the client log), with plain pytest and fakes. It runs on any
  Python from 3.13, Windows included.
- Home Assistant (`tests/python/ha`): everything else (the config entry, the
  websocket commands, the devices and their entities), inside
  pytest-homeassistant-custom-component, which brings Home Assistant's own
  test fixtures: its core in memory, without its frontend or a browser. It
  needs Linux and Python 3.14.

`npm run verify` does not run them; `.github/workflows/python-tests.yml` does,
and [CONTRIBUTING.md](../CONTRIBUTING.md) has the commands.

## Language catalogs

- the texts are in `src/i18n/locales`, one JSON file per language, `en.json`
  being the reference; `TranslationKey` is the keys of that file, at compile
  time. [Translations](translations.md) says how to add a language or a text;
- the build does not bundle them: `scripts/localeCatalogsPlugin.ts` finds the
  files and serves each language as its own lazy chunk (`locale-en`,
  `locale-ro`…), with what it lacks filled from English; the entry keeps
  only the error screen strings;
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

## What loads when

A cold start fetches as little as it can before Home is drawn, and the rest
follows when it is needed:

- the entry chunk (`index.html`): React, the router, the error boundary, the
  first steps of the connection and the lookup that fetches one language.
  About 0.32 MB;
- with it, in parallel: the shell (`src/pages/Home.tsx` and
  `components/dashboard/MainBoard.tsx`: menu, routes, the screen agent, the
  radio) and the Home page (`compact/home/CompactHome.tsx`). The entry starts
  both downloads at once (`components/onboarding/ExperienceGate.tsx` with
  `compact/home/loadCompactHome.ts`), so they do not come one after the other;
- when the browser is idle after the first page (`utils/whenIdle.ts`,
  `preloadShellOverlays` in `mainboard/mainBoardWorkspaces.tsx`): the detail
  sheets, the card and weather settings and the Activity inbox. They are
  rendered through `React.lazy`, so a tap that comes before the preload still
  works, after a short wait;
- the animation features (`src/motion/`): components use `m.div` from
  framer-motion under one `LazyMotion` (`MotionProvider`), whose features
  (animations, exit, hover, tap; no layout or drag) arrive in their own chunk
  after the first render. Before that an element shows without animating. An
  ESLint rule stops `motion` from being imported again, which would put every
  feature back into the first download;
- each page (Rooms, Devices, Media, TV, Radio, Security, Consumption,
  Settings, Profile, Automations), the setup wizard and the baby monitor:
  when opened. Shaka Player (TV) when a channel plays;
- the weather scene's drawing code (`compact/weatherScene/WeatherSceneCanvas.tsx`
  with its `draw*.ts`, `lightning.ts`, `noise.ts` and `sceneState.ts`): on its
  first use, on Home or on the screensaver (`loadSceneCanvas` in
  `WeatherScene.tsx`, once per page). Until then, and where it cannot load,
  the scene is its sky gradient alone (`sceneDefs.ts`, small and static);
- kept in the shell on purpose: the wall tablet screensaver, which shows at
  night, often while the network is down for the router's 05:00 restart, so it
  must not depend on a download. Its weather backdrop is the one exception, and
  it degrades to the sky: Home has usually loaded the drawing code long before.

The bundle budget (`scripts/check-bundle-budget.mjs`) has limits for the entry
chunk, for each file, for the cold start (the entry, the shell and Home with
everything they import statically, JS and CSS, read from Vite's manifest) and
for the total, and `npm run verify` fails when one is crossed. On 2026-11-08
the cold start went from 1.87 MB to 1.45 MB, the entry from 0.60 MB to
0.32 MB and the total from 6.26 MB to 5.96 MB (the Settings trend lines are
plain SVG, `components/ui/sparkline/`, instead of recharts).

## Entity store, registries and the board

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

`useWeatherForecast` reads the real weather entity and reports `unavailable`
without one and `offline` without Home Assistant. Nothing in the app invents
data.

`MainBoard` connects to Home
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

Still open:

- a light that turns on still grows its card in the saved layout, which can
  reorder compact Home tiles; decide whether the compact Home should ignore
  that growth;
- the `__dashboard_pending_*` attributes the overlay writes are read only for
  the lock; the others could go;
- onboarding still fetches the registries once on its own, outside the
  service.
