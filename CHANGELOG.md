# Changelog

## 0.1.0-beta.32 - 2026-10-01

### Changed

- The Casa UI integration is required for the shared documents: the
  beta.28-31 legacy mirror to Home Assistant's frontend system data and the
  frontend's system-data fallback are removed. The old keys are imported
  once, read-only, into a store that is still empty, and otherwise left in
  place (see docs/update-and-rollback.md). Without the integration's
  commands Casa UI says so instead of saving elsewhere. The panel bridge
  allows system data only for the dashboard reset marker.
- TypeScript also runs with `noUncheckedIndexedAccess`; ESLint has no
  warnings left; `WeatherForecastEntry` replaces `MockWeatherForecastEntry`
  and the deprecated `Mock*` entity aliases are gone.

### Fixed

- `downsampleNumberSeries` returned `[undefined]` for a single point.
- The panel distribution contract test passed without checking when a
  Python constant was missing.

## 0.1.0-beta.31 - 2026-09-30

### Added

- Radio has its own page and menu entry after TV (`/media?tab=radio`): the
  playing station with volume, favourite and sleep timer, where to play,
  search, favourites, recently played and all stations. Media keeps a short
  radio shelf.
- Music library on Media ("Acum | Bibliotecă"): the Music Assistant library
  (artists, albums, playlists, tracks) with search, covers, play now / play
  next / add to queue on a chosen player, the player's queue with next,
  previous and clear, and favourites. Seven `casaui/music/*` commands; covers
  come through `/api/casaui/music/image/<session>/<id>` (only ids an answer
  handed out, only MA's own image proxy, bounded cache).
- Members see the notification rules read-only (Settings › Casa mea ›
  Notificări, `casaui/notifications/summary`).

### Changed

- TypeScript runs with `strict`, `noUnusedLocals`, `noUnusedParameters`,
  `noFallthroughCasesInSwitch` and `noImplicitOverride`; shared value helpers
  live in `src/utils`; live Home Assistant data is typed `HaEntityState`
  (the `Mock*` names remain as deprecated aliases for one release).
- Rules that watch every battery or safety sensor skip hidden and disabled
  entities.

### Fixed

- Irrigation errors (offline, command rejected, save failed) showed as info
  notifications because they used an unknown type; they are alerts again.

## 0.1.0-beta.30 - 2026-09-30

### Added

- Home is the showcase page: a hero with a large clock, the greeting and the
  chosen weather (animated icon, feels-like, high/low, humidity, wind, rain,
  UV, sunrise/sunset and MotoMeteo's frost, riding score, air quality, pollen
  and road temperature), a 24 h forecast strip, a Lights panel with every
  light in Home Assistant by room and "Stinge tot" with undo, and a glance row
  (who is home, what needs attention, power right now).
- House modes ("Acasă", "Plecat", "Noapte", "Vacanță", editable): mode
  buttons on Home, an editor in Settings › Casa mea › Moduri, and
  `select.casaui_mod_casa` plus `casaui.activate_mode` run by the
  integration; optional automatic switching (everyone away, first arrival,
  time or sun). Modes never unlock, and "all climate" leaves out devices
  that are not room climate.
- House health (Settings › Casa mea): batteries, devices and integrations
  not answering, the Zigbee network by link quality, the dongle's automatic
  recovery history and available updates, with one Activity item when
  something is critical. Media players that are simply off are listed but
  not counted.
- Actionable notifications (Settings › Administrare › Notificări): rules
  run by the integration (left open, left on, stopped answering, low
  battery, leak/smoke/CO, custom) with buttons on the phone that are
  single-use, expire and only work for the people notified.
- Energy on the Consumption page: kWh and cost per day, week, month and
  year from Home Assistant's statistics, comparisons, top consumers, power
  right now, a day/night tariff, and an Activity item for unusual use.
- Wall-tablet mode (per device): screensaver with clock, weather and quick
  buttons, night dimming (Fully Kiosk brightness when available), wake on
  touch or a motion sensor, a kept-awake screen, the last known home shown
  instantly on reload or during an outage, and larger tiles.
- TV on iPhone and iPad: devices without Widevine play the channels with an
  official clear stream (Digi 24, TVR 1-3, TVR Cultural) through the DigiTV
  add-on's HLS proxy (add-on 1.2.0) and the relay; protected channels stay
  listed, dimmed, with the reason and a "Doar ce merge pe acest dispozitiv"
  filter.

### Fixed

- A fresh install, where Home Assistant holds no shared layout yet, builds
  Home from Home Assistant's areas and publishes it as the first shared
  layout (compare-and-set against "no document", or the old system data key
  when the integration lacks the store), instead of showing an empty Home
  until someone enters edit mode. A browser that still holds a layout of its
  own keeps the explicit transfer, and an existing layout is never replaced.
- The account's sidebar choice (`casaui_shell`, exactly `{ hide_sidebar }`)
  now passes the panel bridge. Both allow-lists refused every user-data key
  but `core`, so hiding Home Assistant's sidebar never reached the other
  devices.

## 0.1.0-beta.29 - 2026-09-30

### Added

- Error reports: crashes, unhandled errors, failed chunk loads, bridge drop
  loops and repeated command failures on any device are sent (redacted,
  deduplicated, rate-limited) to Home Assistant's log under
  `custom_components.casaui.frontend` (`casaui/client_log/report`), and
  admins see them in Settings › Advanced › "Jurnal Casa UI"
  (`casaui/client_log/list`).
- The deploy script checks every deploy (entry loaded, panel version, every
  asset served with the right type, the release's websocket commands, no new
  Casa UI errors in the Core log) and rolls back on failure; `--restart`
  restarts Core itself and waits for ZHA; `--dry-run` checks without
  installing.
- A nightly GitHub Actions job installs Casa UI into a real Home Assistant
  (demo integration, Romanian) and drives it with Playwright.
- The weather detail says when the chosen service (MotoMeteo) is not
  answering and another one is shown in its place.

### Changed

- An entity store (useSyncExternalStore with per-entity subscriptions) feeds
  the pages, so a state change re-renders only what reads it; registries load
  once and follow Home Assistant's registry events (bridge protocol 7).
  MainBoard went from 8,617 to 435 lines, split into focused hooks.
- Languages load on demand: the entry chunk went from 1.31 MB to 0.54 MB.
- Casa UI follows the language chosen in the Home Assistant profile, else the
  server language, before the browser's.
- A weather service that is chosen but not answering gives way to the best
  available one.
- A light turning on no longer grows its card and reorders Home.
- One visual material: the remaining glass styles and skin.css are gone;
  confirmation dialogs are readable in the light theme.
- ESLint runs in `npm run verify` and CI.

### Removed

- The demo lamp, climate and speaker state (useDashboardState) and their
  fallbacks; react-colorful.

## 0.1.0-beta.28 - 2026-09-30

### Added

- Card settings in the compact UI: in Home's edit mode each card has a
  settings sheet (name, device, linked controls, a lock's battery, a
  switch's power meter, and for locks and alarms the code settings behind
  the same permission and confirmation as before). Weather has its own
  settings sheet (service, unit, forecast kind and days).
- Shared documents with compare-and-set: the dashboard layout, its revision
  archive and the app configurations now live in the integration
  (`casaui/config/get`, `casaui/config/set`, `.storage/casaui_*`), and a
  write only lands if nobody changed the document in between. The current
  documents are imported on first use and mirrored back for one release.
- Media: speaker groups in the player detail ("Mută aici", "Adaugă camera",
  "Scoate din grup"); light effects, climate humidity and swing, media
  mute/shuffle/repeat/sound mode and vacuum spot and room cleaning in the
  compact details.
- People open a detail from Home; Activity has real tabs, Open for device
  alerts, Snooze undo and says who an ignore applies to; sheets close by
  dragging down on phones.

### Changed

- Every device detail opens from any page (Media, Security, Activity,
  toasts, search).
- Media lists each player once, "Now playing" first, one button per card;
  sliders send once on release.
- The Consumption editor is a compact sheet.
- Romanian copy uses "tu" throughout and correct plurals ("20 de posturi");
  the remaining Italian strings are translated and the audit catches new
  ones.
- Accessibility: 44 px targets across the compact UI, labelled controls,
  visible focus and focus return, checked by a new Playwright spec.
- Home renders only the tiles that changed; number and date formatters are
  cached.

### Removed

- The old panel system: RightSidebarManager, ContextSidebar, the
  settings/*Controls panels, the old widget cards, the grid builder and
  GridTestView, react-grid-layout, and about 700 translation keys only they
  used. MainBoard went from 11,760 to 8,617 lines; the bundle from 6.17 to
  5.15 MB.

## 0.1.0-beta.27 - 2026-09-30

### Added

- TV through Home Assistant: the TV page asks the integration for a session
  (`casaui/tv/session`) and plays everything through
  `/api/casaui/tv/<session>/…`, so it works away from home and the DigiTV
  add-on's token never reaches a browser. The integration finds the add-on
  and its token through the Supervisor; there is nothing to set up.
- Compact details for every device kind: lock (with recent activity), alarm
  panel (arm modes, keypad, SOS behind a confirmation, recent activity),
  camera (live view while open, PTZ, recent detections and clips), weather,
  vacuum, sensors with a 24 h sparkline, scenes, scripts and buttons,
  numbers and selects, humidifier, water heater, valve and siren. Scenes,
  scripts, helpers, humidifiers, water heaters, valves and sirens can now be
  generated as cards (existing homes get them after Regenerate).
- Visible toasts for commands Home Assistant refused or never confirmed, for
  late confirmations and for the connection dropping and coming back.
- Radio: retry, volume on phones and on Music Assistant players, favourites
  saved in Music Assistant (`casaui/radio/favorite`), a sleep timer, recently
  played, working lock-screen controls and space reserved for the mini
  player.
- Search and a one-tap Activity bell on phones; badges read as counts.
- Automated gate: a GitHub Actions workflow runs `npm run verify` and the
  Playwright suite, a MainBoard smoke test and a refreshed e2e suite.

### Changed

- Rooms uses the same tiles, commands and details as Home. Its editors are
  proper dialogs, and a Select button replaces long-press.
- Settings grouped as "Casa mea", "Pentru mine" and "Administrare", without
  duplicate or placeholder pages; the theme moved to Settings › Aspect; the
  connection page in the panel shows status and Reconnect only.
- Security, Consumption and Irrigation restyled; sensors are labelled by
  type; Events come from the Home Assistant logbook; Consumption setup no
  longer dead-ends on phones; `dark:` styles follow the app theme.
- Automations: records stored in Home Assistant, each automation listed
  once, the list first and the builder in a sheet.
- The baby monitor opens over the app instead of replacing it (radio keeps
  playing, Back returns where you were), holds a screen wake lock, uses
  plain words for parents, shows only when set up, and its PTZ works from
  the keyboard.
- The alarm keypad restyled; its Romanian copy uses "tu".
- Covers and valves stop when tapped while moving instead of reversing;
  sliders keep their value until Home Assistant confirms.

### Removed

- Unused modules (old notification panel, activity center, profile chip,
  side panel, and others) and the matter-js and js-yaml packages.

## 0.1.0-beta.26 - 2026-09-29

### Added

- TV page, next to Media: the channels of the DigiTV add-on in Casa UI's own
  style, with the programme on now, favourites, search and a player sheet
  (fullscreen and picture in picture). Shaka Player is loaded only when a
  channel starts. The service address and token are set once by an
  administrator and kept in Home Assistant; the service answers on the home
  network only, and the page says so when it cannot be reached.
- Cards hidden on Home are kept with their settings and listed in edit mode,
  where they can be shown again. Rebuilding the dashboard keeps pins, wide
  cards, hidden cards, per-card settings and the order inside each room.
- Security settings and the devices hidden in Rooms are stored in Home
  Assistant, so every device shows the same choices.
- Attention preferences are shared through Home Assistant too; dismissing an
  alert from the inbox can be undone.

### Changed

- Taps show their progress on the tile: waiting, "slow device" after the
  usual timeout (cloud devices get 20 s) and a visible failure. A second tap
  is blocked while one is in flight.
- While Home Assistant is loading or unreachable, tiles say so instead of
  "Unavailable" and offer no toggle.
- Locks, garage doors and gates open their detail instead of toggling from
  the tile; in Rooms, locking stays one tap, unlocking goes through the detail.
- Installing updates, rebooting the host and creating or restoring backups
  need the new "system maintenance" permission.
- Security lists sensors that do not answer first, as "Unavailable".
- Panel bridge protocol 6: the panel reports Home Assistant's own connection
  state, batches state changes, answers a heartbeat and sends area changes
  live. A hidden tab no longer marks the connection as lost.
- Frontend files are cached by version plus content hash, and index.html is
  never cached, so a deploy is picked up on the next load.
- The deploy script swaps the install in atomically and, when only the
  frontend changed, reloads the Casa UI entry instead of restarting Core.

### Security

- Radio logos and the radio stream relay only connect to public addresses,
  checked at every redirect.

## 0.1.0-beta.25 - 2026-09-29

### Fixed

- Most radio logos were missing: a logo larger than one network chunk was
  read cut short and could not be decoded. Downloads are now read whole
  (55 of the 60 stations have a logo; the rest show a monogram).

## 0.1.0-beta.24 - 2026-09-29

### Fixed

- Radio station logos never showed: the dashboard's Content Security Policy
  allows images only from Home Assistant or as data: URIs. Home Assistant now
  fetches each logo (Music Assistant's image, else the Radio Browser
  favicon), renders it as a 96 px WebP, keeps it on disk and sends it inside
  the station list. Stations without a logo get a coloured monogram, and the
  list refreshes by itself while the first logos are being fetched.
- The mini player showed a broken image for stations with a logo.

### Changed

- The owner's own stations are always shown in full; only SomaFM's long
  list folds.

## 0.1.0-beta.23 - 2026-09-29

### Changed

- The Casa UI panel is registered with `embed_iframe`, like the baby
  monitor's: Home Assistant no longer drops it after five minutes with the
  page hidden, so radio on this device keeps playing on a locked phone or in
  a background tab.

## 0.1.0-beta.22 - 2026-09-29

### Fixed

- Radio on this device: when the address Music Assistant has for a station
  is dead or HLS, the relay tries the station's other Radio Browser entries
  (Europa FM, Radio ZU), keeps the one that worked first, and looks them up
  again only when all fail.

## 0.1.0-beta.21 - 2026-09-29

### Added

- Radio on the Media page: the stations of the Music Assistant library,
  played on this device or on a Music Assistant player. On this device the
  stream goes through a relay in the Casa UI integration (plain http and
  Shoutcast stations play inside the https dashboard), reconnects by itself
  when it drops, keeps playing across pages and shows on the lock screen.
  A mini player shows what plays, where, and stops it.
- Every Media player opens its detail sheet, and the detail sheet can move
  a device to another room (administrators).
- System status shows the real CPU temperature, ping latency, public IP,
  internet status, load average, swap, host traffic, speed test, power
  supply, Zigbee coordinator and Home Assistant versions.

### Changed

- The panel bridge is at protocol 5 (`radio_stream`): it may sign the radio
  relay of one library station and list the stations.
- Idle Media players no longer say "no title reported" or "no controls";
  a player that is off gets a power button.

### Fixed

- System status took add-on sensors for the host (RAM 6%), the router's
  public IP for the local one, the speed test's failure value as latency
  (1 800 000 ms) and the backup manager's state as the last backup.
- The critical zone buttons were unreadable in the light theme.

## 0.1.0-beta.20 - 2026-09-29

### Added

- The weather detail lists the sensors named after the weather entity
  (for MotoMeteo: riding score, air quality, PM2.5 and PM10, pollen, road
  temperature, frost risk, alerts).

### Changed

- Ozone counts as a reading when Casa UI picks the weather entity, so the
  richer MotoMeteo entity wins over Apple Weather.

## 0.1.0-beta.19 - 2026-09-29

### Fixed

- The weather forecast is asked only in the kinds the entity serves; the
  others failed in Home Assistant and filled its log every ten minutes.

## 0.1.0-beta.18 - 2026-09-29

### Added

- Settings lists each ignored or snoozed alert, with a button to turn it
  back on.

### Changed

- Ignored and snoozed alerts are kept in Home Assistant, so the choice holds
  on every device and browser. Ignore now lasts until you turn the alert back
  on, even if the problem clears and comes back.
- Stronger contrast in both themes: darker secondary text, visible borders,
  a canvas one step darker behind the cards.
- Rooms on a wide screen stacks its sections in columns, with no holes
  beside a tall section; empty sections take one line.
- Weather picks the entity that has a forecast and the most readings when
  none was chosen.

### Fixed

- The current room chip lost its label on hover.
- The floor chooser and the room management screens were unreadable in the
  light theme.
- Two or three switches in a room were squeezed to a few letters at tablet
  width.
- Settings pages scrolled under a transparent header; the header now
  scrolls away with the page.

## 0.1.0-beta.17 - 2026-09-28

### Added

- Ignore all in the Activity inbox.
- The people chip on Home opens who is home and where the others are.
- Profile lists your personal devices by name and place, with a way to
  choose them in Home Assistant.

### Changed

- Rooms and Media headers scroll away with the page instead of pinning and
  shrinking over the content.
- Entities hidden or disabled in Home Assistant are left out of Home and
  Media.

### Fixed

- Ignored or snoozed alerts no longer come back after a reload or a Home
  Assistant restart.
- Personal devices were never found: the person's trackers are read from
  `device_trackers`.

## 0.1.0-beta.16 - 2026-09-28

### Added

- Device details in the compact style: a big set point with mode, fan and
  swing choices for air conditioners, brightness, colour temperature and a few
  colours for lights, speeds, modes and direction for fans, open, stop, close
  and position for covers, playback, volume and source for players. The
  device's own extra switches and readings are listed below, and All controls
  opens the full panel.
- Search on Home (Ctrl K) finds a device or a room and opens it.
- The sidebar names the home it shows and its rooms; phones show it under
  the title. The weather chip says what the weather is.

### Changed

- The labelled sidebar starts at 1280 px; tablets get the icon rail.
- Rooms picks the room from a row of chips, and empty sections take one line.
- The version change makes browsers load the new interface instead of a
  cached copy of the previous one.

## 0.1.0-beta.15 - 2026-09-28

### Added

- The baby monitor plays in Casa UI through the same player as its Lovelace
  page (webrtc-camera wrapped by `bebe-live-card`), from the named go2rtc stream
  `bebe`, with sound, the frame watchdog and seamless reconnects.
- A `Bebe` entry in the Home Assistant sidebar, at `/bebe`, opens Casa UI
  straight on the camera. It is registered as an embedded panel so Home
  Assistant does not unload it after five minutes in the background.

### Changed

- A new, compact interface. Home is generated from your Home Assistant areas
  as one grid of tiles per room, where the icon switches a device and the
  rest of the tile opens its details; editing is reorder, pin, wide and hide,
  in place. There is one navigation per screen size (sidebar, icon rail, tab
  bar with More), one Activity inbox for alerts and history, solid surfaces
  and the Geist typeface. Profile now lives in Settings, and background
  themes are gone with the glass. The freeform card builder is retired.
- The panel bridge is at protocol 4: it may have `/api/webrtc/ws` signed and
  nothing else, and forwards the panel route for deep links.
- MapLibre 6.11.2 and js-yaml 4.3.2 clear the release audit; MapLibre ships as
  its own three modules under `assets/vendor/maplibre`.

### Fixed

- `npm run deploy` works on a laptop where application control blocks Git for
  Windows' own `tar`.

## 0.1.0-beta.14 - 2026-09-07

### Added

- Essential multilingual experience in Italian, English, and French, with the
  initial language detected from Home Assistant or the browser and an explicit
  language selector in Profile, saved on each device.
- Complete translations for onboarding and reconnection, Home, Rooms,
  Settings, App Library, and the Irrigation workspace, including their nested
  pages, dialogs, empty states, errors, and accessible labels.
- Localized `Coming soon` protection for routes that are not ready to offer a
  consistent translated experience yet.
- English release notes generated automatically for GitHub and the HACS update
  preview, plus a French Home Assistant Config Flow translation.

### Improved

- Home Assistant entity states, dates, times, and numbers now follow the active
  language without changing user-defined entity, device, area, or person names.
- Apple devices now use the native system font stack consistently with Windows
  and Android.
- App Library and Irrigation navigation, configuration, calendar, consumption,
  zone management, and demo previews now share the same localization contract.
- Release checks now audit untranslated strings and test a deterministic Italian
  browser locale while retaining explicit English and French coverage.

### Fixed

- Compatibility with Home Assistant versions that do not expose
  `frontend.async_panel_exists` through the same API.
- Tablet navigation no longer maps the App Library icon to the Home route when
  the sidebar switches to its compact layout.
- Legacy test selectors and accessibility contracts now follow the localized
  navigation and control labels.

## 0.1.0-beta.13 - 2026-09-01

### Added

- Integrated Support & feedback center with direct access to bug reports,
  feature requests, Discussions, and local diagnostics.
- Contextual help in Rooms device lists explaining selection, long press, and
  section customization.
- Explicit choice when removing a stack: keep its cards on the canvas, remove
  them with the stack, or cancel.

### Improved

- More compact and complete desktop/tablet sidebar on intermediate viewports.
- Smoother Rooms header while scrolling, compatible with touch dragging.
- Grid and horizontal stacks now derive automatic width from their content and
  respect the configured column count in manual mode.
- Favorites stacks populate automatically without removing cards that were
  already placed manually on the canvas.
- Public repository assets and documentation aligned with the Casa UI brand
  and the HACS information view.

### Fixed

- The System section now always opens at the top of the page.
- README images render correctly in the HACS information view.
- Cards at the bottom of stacks are no longer clipped, and automatic layouts
  no longer leave unused horizontal space.
- Stack removal now requires an explicit decision, preventing accidental loss
  of contained cards.

## 0.1.0-beta.12 - 2026-08-31

### Changed

- The public product name is now **Casa UI**, better reflecting its role as a
  Home Assistant dashboard and builder.
- The public repository was renamed to `sa-popescu/casa-ui`; GitHub preserves a
  redirect from the previous address.
- Panel title, Config Flow, HACS, onboarding, documentation, and user-facing
  messages now use the new brand consistently.
- `casaui` remains the compatible technical domain for the integration,
  storage, internal URLs, and HACS package; existing layouts require no
  migration.
- Added 256/512 px icons and documentation for Home Assistant brand assets.

## 0.1.0-beta.11 - 2026-08-28

### Improved

- New responsive promotional image for the GitHub repository and HACS page.
- Complete separation between Demo fixtures and real data: cards, catalog, and
  panels no longer use simulated values in a Home Assistant session.
- Rooms keeps separate preferences for Demo and real homes and no longer
  invents rooms when Home Assistant exposes no areas.
- Nested Consumption pages now use the shared nested-page header.
- Security logs are empty in real homes and explicitly marked as demonstrative
  in Demo mode.

### Fixed

- Stacks preserve their configured width when a Light changes state. Automatic
  expansion can use more rows without resizing adjacent cards or changing the
  persisted layout.
- Light panel no longer crashes for entities without `hs_color`.
- Real cards no longer inherit capabilities or fallback values from Demo mock
  entities.
- Minor responsive alignment fixes for Light, Climate, Consumption, and App
  Library.

## 0.1.0-beta.10 - 2026-08-28

### Added

- Irrigation redesigned as an independent responsive workspace with Overview,
  Zones, Calendar, Consumption, and shared home configuration.
- Guided setup for valves, weather sensors, soil sensors, and meters, with
  suggestions based on available Home Assistant entities.
- Real consumption history for 7 days, 30 days, and 12 months, including data
  caching and refreshes that preserve existing values instead of showing `N/A`.
- Clearly separated Demo mockups for Utility Room and Pool & Spa.
- Recognition of an existing shared Casa UI configuration from a new origin,
  including `localhost`, avoiding repeated setup for the same home.
- Roadmap for a server-side irrigation engine with scheduler, watchdog, safe
  recovery, and fail-closed controls in the HACS integration.

### Improved

- Panel/iframe onboarding now distinguishes a new home from an existing Domus
  UI installation.
- Mobile and desktop App Library layouts, contextual navigation, and immersive
  pages.
- Irrigation sensor formatting with consistent rounding and readable units.
- App configuration is shared through Home Assistant while the browser remains
  a local cache.

### Fixed

- Scenario card removal from the Builder.
- Shared configuration recovery and panel-bridge allowlist for new
  initialization and reset flows.
- Mobile padding, loading states, and Consumption card updates.

### Known limitations

- Irrigation beta does not yet replace an autonomous controller with a
  server-side watchdog. Manual commands must be supervised, and beta scheduling
  must not be the only safeguard for a real installation.

## 0.1.0-beta.9 - 2026-08-25

### Added

- Authoritative shared reset with blocking progress and Home Assistant storage
  verification.
- Synchronized reset tombstone preventing secondary browsers and devices from
  republishing obsolete layouts.
- Local reset recognition preventing loops in the new onboarding flow.

### Fixed

- Reset removes layouts, history, caches, drafts, and card secrets without
  treating an intentionally cleared store as a first migration.
- Secondary devices keep Home Assistant credentials, passkeys, and personal
  preferences when applying a global reset.
- Panel bridge now validates the reset marker through a strict schema and
  allowlist.

## 0.1.0-beta.8 - 2026-08-25

### Fixed

- Panel registration is compatible with current and future Home Assistant APIs.
- `handle_safe_area` is passed only when supported by the installed Home
  Assistant version.

## 0.1.0-beta.7 - 2026-08-25

### Fixed

- Home Assistant manifest aligned with Hassfest, including local-push IoT class
  and ordered keys.
- YAML configuration explicitly excluded for the Config Flow-only integration.
- Added the Hassfest workflow required for submission to the public HACS store.

## 0.1.0-beta.6 - 2026-08-25

### Added

- Public **DomusOS** identity applied to the app, GitHub project, Home Assistant
  panel, and HACS distribution.
- HACS integration with Config Flow and automatic panel registration.
- `casaui.zip` release package, HACS validation, and tag-based automated
  publishing.
- Complete GitHub README with real screenshots, page matrix, and HACS
  installation.
- Shared `Coming later` state for unfinished features.

### Fixed

- The `dist` build now includes `ha-dashboard-builder-panel.js`, preventing
  partial updates between the app and iframe bridge.
- App and bridge declare protocol and persistence capabilities so mismatched
  versions can be diagnosed.
- Edit Mode reports specific errors for outdated bridges, insufficient
  permissions, conflicts, or unavailable HA storage.
- Updated `js-yaml` and `nanoid` to versions resolving release-gate advisories.

## 0.1.0-beta.5 - in preparation

### Improved

- Greeting is now a stable home summary without duplicating weather and values
  from individual cards.
- Mock weather is restricted to Demo mode and explicit mockups.
- Separate states for unconfigured weather and Home Assistant offline.

### Fixed

- Removed artificial forecasts when Home Assistant returns no forecast data.
- Weather card and panel now show explicit unconfigured, offline, and forecast
  unavailable states.

## 0.1.0-beta.4 - in preparation

### Fixed

- Correct active state for desktop navigation, mobile drawer, and bottom bar
  while running inside the iframe panel.
- Explicit initial Home route for internal panel navigation.
- Nested route matching now uses the effective React route rather than the
  iframe's static URL.

## 0.1.0-beta.3 - in preparation

### Fixed

- Added `config/area_registry/list` to app and panel-bridge allowlists.
- Organize can once again read the area registry through the panel.
- App and bridge are distributed together in one versioned directory for
  atomic updates and rollback.

## 0.1.0-beta.2 - in preparation

### Added

- Mandatory welcome screen for every new installation, including the Home
  Assistant panel.
- Automatic Home Assistant session detection after choosing to connect a home.
- Timed fallback to classic setup when no home is detected.

### Fixed

- Migration for panel installations left in the old intermediate `detected`
  state.
- Responsive tests updated for the new connection flow.

## 0.1.0-beta.1 - technical baseline

### Added

- Initial onboarding with isolated Demo mode, OAuth, and panel-bridge detection.
- Explicit confirmation of the home detected inside iframe/panel installations.
- Centralized permissions, fail-closed behavior, and local confirmation for
  sensitive actions.
- Backups, restore, reset, and recovery snapshots without secrets.
- Shared command coordinator with pending, confirmation, timeout, and rollback.
- Undo/redo, responsive preview, and editor save status.
- Shared Glass components and semantic theme system.
- Installation, update, rollback, and security documentation.
- Versioned distribution package with manifest and SHA-256 checksums.

### Changed

- Updated React and React DOM to 19.2.8.
- Updated React Router to 8.3.0.
- Aligned the `panel_custom` name with the Web Component registered by the
  bridge.
- Made application routes immutable through a central registry.
- Reduced MainBoard and split responsibilities into dedicated controllers and
  services.
- Migrated Sensor, Light, and Switch to the first container-owned phase.

### Security

- Tokens, PINs, codes, passkeys, and local snapshots are excluded from backups
  and synchronization.
- One-time OAuth state with expiration and same-origin return URL.
- Same-origin panel bridge with allowlist and request/response correlation.
- Production CSP without `unsafe-eval`.
- Alarm and Lock share one gate and do not display negative validation before
  submitting a command.

### Known limitations

- The beta is not a certified security system.
- Calendar, Map, Lists, and the official app are not yet available.
- Advanced hardware testing for Climate, Cover, Vacuum, and some Lock/Alarm
  capabilities is still incomplete.
- The bundle remains within the blocking limit but needs additional code
  splitting.
- The final anti-clipping matrix will resume after the container-query pause.
