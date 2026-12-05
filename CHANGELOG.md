# Changelog

## 1.34.0 - 2026-12-05

### Added

- You can write to the supervisor's AI (Settings > System > Supervisor, "Talk
  to the AI assistant"), for example "look now and fix the errors". It reads
  your words with every problem in Home Assistant's log right now, warnings
  included, the integrations that are down and the add-ons, answers you, and
  works on the problems your message is about (up to five at a time), with
  the same actions, backups and undo as on its own. Its answer and an undo
  button for each change come into the conversation.
- "Fix the errors now" there, and "Fix with AI" on the Errors and warnings
  page, hand every problem in the log to the AI at once.
- Questions have their own allowance (30 more AI calls a day, no ten-minute
  wait); the AI never works on warnings by itself, only when asked.

### Fixed

- The supervisor no longer reloads an integration because its device is out
  of reach: the AI is not offered a reload for a device that does not answer
  on the network (it says what to check instead), and the Gree A/C
  integration (gree_custom) is never reloaded, since a reload while the A/C
  is offline deletes its entities and it never binds again.

## 1.33.2 - 2026-12-05

### Fixed

- "Devices without a room" no longer asks for a room for things you carry:
  phones and tablets running the Home Assistant app, GPS trackers (iCloud,
  Life360, OwnTracks…), Casa UI browser devices and Music Assistant's web and
  app players. They are counted with the left-out devices instead.

## 1.33.1 - 2026-12-05

### Fixed

- The supervisor's AI never disables a camera, a media player, a lock, a
  thermostat or a cover any more: a camera can be cast to the TV, which no
  automation or Casa UI page shows (it disabled the SD Direct stream).
- A fix is no longer judged "still happening" because of errors logged while
  it was being applied; the look after a fix only sets the new baseline.
- Undoing a disabled entity brings it back at once (its integration is
  reloaded), not after Home Assistant's own half-minute wait.

## 1.33.0 - 2026-12-05

### Changed

- The supervisor's AI now fixes things instead of only giving advice. It
  follows every error in Home Assistant's log (and every integration and
  repair the rules could not fix) as one problem, however often it repeats,
  and takes the one still happening to the AI, with the YAML around what the
  error names and what was already tried. The AI may pick one action:
  reload an integration or a YAML domain (or all of them), restart an
  add-on, disable an entity nothing uses (no automation, script or Casa UI
  page), or replace one exact excerpt of automations.yaml, scripts.yaml,
  scenes.yaml, configuration.yaml or a package, under Home Assistant's
  configuration check, with the old file kept and put back when the check
  fails. A quarter of an hour later it checks the error stopped: the push
  says "Problem solved", or it tries something else, at most twice, then
  says what you should do. Harmless messages can be muted. Nothing is ever
  deleted, at most 10 changes a day, and every change has an "Undo the
  change" button in Settings > System > Supervisor.
- Network blips are asked about once they last half an hour (a camera
  stream failing all day is no longer just reported once).
- A light group whose lights are all gone is no longer reloaded over and
  over (helpers built from other entities are skipped).
- Up to 30 AI questions a day, 10 minutes apart (the key is free now).

## 1.32.1 - 2026-12-05

### Changed

- The supervisor asks its AI (Google Gemini) much less, so a paid Gemini key
  costs close to nothing: at most 8 questions a day (was 20), never two
  within half an hour, and not at all about log errors that only say a
  device or a cloud was out of reach for a moment (network unreachable, DNS
  timeouts, connection refused). Those are still in the journal and the
  push. Each question now lists only the integrations the problem is about
  (at most 40), not the whole house, so it is several times shorter.

## 1.32.0 - 2026-12-04

### Added

- Settings > Accounts and services > Car: the house's cars and when their
  papers expire (rovinietă, RCA, ITP, CASCO, first-aid kit, extinguisher).
  The official checks (portal.etoll.ro for the vignette, AIDA for RCA, itp.ro
  for ITP) all ask for a captcha, so Casa UI cannot read them in the
  background: the page opens each one, and the dates are written there.
  Every morning at 9 Casa UI sends a notification (casaui.notify, page
  "masina") 30, 7 and 1 days before a date, on the day and once after it,
  and fires casaui_vehicle_reminder for automations. Each paper with a date
  is a sensor, such as sensor.b123abc_rovinieta, with days_left.

## 1.31.0 - 2026-12-04

### Added

- Settings > Accounts and services has two new providers next to e-bloc.ro.
- DIGI: Casa UI reads My DIGI (digi.ro) itself. Add the account with its
  e-mail address and password, then type the code DIGI sends by SMS (and
  pick the address when the account has several). Casa UI shows what is left
  to pay, the due date and the latest invoice, and adds
  sensor.digi_de_plata, sensor.digi_ultima_factura, sensor.digi_scadenta and
  binary_sensor.digi_factura_de_plata. The password is not kept: DIGI's
  session is, for about three months, and when DIGI ends it the account says
  "sign in again" (and a repair appears). A new invoice fires
  casaui_digi_new_invoice for automations.
- Hidroelectrica: the contracts the Hidroelectrica integration reads, with
  the balance, an overdue invoice, the latest invoices, the last index and
  this year's consumption, and the meter index sent from the same page while
  the reading window is open.
## 1.30.1 - 2026-12-04

### Fixed

- An add-on's log opens again on Home
  Assistant 2026.12. Home Assistant removed the internal handler Casa UI read
  logs through, so the page failed and left an ImportError in Home
  Assistant's log; Casa UI now reads the log through the Supervisor client
  (and still through the old handler on older Home Assistant).

## 1.30.0 - 2026-12-04

### Added

- Casa UI's supervisor (Settings > System > Supervisor). Every five minutes
  it reloads integrations that fail to start or whose entities all stopped
  responding (at most three times a day each, never Casa UI itself or the
  devices that are unavailable whenever they are switched off), reports new
  errors in Home Assistant's log and new repairs, and pushes what it did to
  the administrators; the notification opens its journal. It never deletes
  or disables anything.
- What the rules cannot fix goes to an AI assistant, any `ai_task` entity
  (Google Gemini's free tier works): it may pick one action from a fixed
  list (reload an integration, reload automations or scripts, restart an
  add-on), at most 20 questions a day, and its summary leads the push.
- `casaui.supervisor_report`: an assistant that fixed something by itself
  writes it in the same journal and push.

## 1.29.4 - 2026-12-04

### Fixed

- After a restart of Home Assistant or HAOS the installed app no longer opens
  on a bare "404: Not Found" (or the tunnel's 502/503 page) while Casa UI is
  still loading. It shows "Casa pornește…" instead, asks the server again
  every few seconds, and opens by itself once Home Assistant is ready.

## 1.29.3 - 2026-12-04

### Fixed

- The latency chart in Settings > System no longer stays on "Date
  insuficiente" when Home Assistant has little or no recorded history for the
  ping sensor: the readings that arrive while Casa UI is open are added to the
  line, and a short history is asked for again after five minutes instead of
  never.

## 1.29.2 - 2026-12-04

### Fixed

- The baby monitor no longer shows the player's red "Reconectare…" band at
  the top of the picture, where it sat under the status bar and the Back
  button and could not be read. The badge in the corner says the same.

## 1.29.1 - 2026-12-04

### Fixed

- The baby monitor and the camera viewer come back by themselves after the
  app was left for another one: back in the foreground, the connection to
  Home Assistant is checked at once and replaced if the phone let it die,
  and a picture that has not come back within a few seconds is rebuilt.
  The same happens when Home Assistant comes back after a drop.
- The camera's own technical text ("Conexiunea cu Home Assistant este
  indisponibilă", "error") no longer shows over the Back button; the badge
  in the corner says "Se reconectează…" while Home Assistant is away.

## 1.29.0 - 2026-12-02

### Changed

- The calendar is now apart from the lists and reminders: Calendar and Lists
  are two entries of their own (More, and the tablet's menu), and Home has a
  card for each.
- The calendar shows the next two weeks: a strip of days with a dot for each
  calendar that has something that day, chips to show or hide each calendar
  (remembered on the device), and every event as a card tinted with its
  calendar's colour, with its time, calendar and place.
- In the event editor the calendar is chosen among chips in their colours,
  and the date and time fields fit the width of an iPhone.

### Added

- An event's place can be searched as it is typed, among real places and
  addresses near the house (OpenStreetMap's data through Photon, asked by
  the integration with `casaui/places/search`; only the typed text and the
  house's rounded coordinates leave Home Assistant). Any place opens in
  Google Maps.

## 1.28.0 - 2026-12-02

### Added

- A search at the top of Settings that finds anything: every page of
  Settings, Casa UI's and Home Assistant's, by its name or what it is for
  ("wifi", "temă", "backup"), and, for an administrator, each integration,
  add-on, device, scene, script, automation and helper by name. An
  integration opens unfolded on its page; something not set up yet offers
  the integrations that can be added, already searched for the word.

### Changed

- Settings is simpler: what wants attention now (the house's health, an
  integration that does not work, repairs, updates), then eight categories,
  each one row that names what it holds (Home; Integrations and devices;
  Automations and scenes; Alerts and notifications; People and accounts; Look
  and this device; System and maintenance; Advanced). Casa UI's and Home
  Assistant's settings sit side by side in the category they belong to, so
  the integrations are two taps from Settings instead of three. Back from a
  page leads to its category.

## 1.26.1 - 2026-12-02

### Fixed

- A device's "Needs attention" now names the unavailable entities and offers
  what can be done: reload the integration, or disable them.
- Entities no integration provides any more (left behind by a rename, which
  Home Assistant only restores from its registry) are shown apart, as
  "Entities left without a source", with a confirmed Remove. They no longer
  make a device look partly unavailable.
- A button, scene or event that was never used ("unknown") no longer counts
  as unavailable.
- The panel bridge passes `config/entity_registry/remove`, exactly
  `{ type, entity_id }`, for administrators.

## 1.26.0 - 2026-12-02

### Added

- Casa UI's own notifications, with its name and icon: the installed app
  (Casa UI added to the home screen) turns them on in Devices › This device ›
  Notifications. They come through the browser's push service (Web Push,
  signed with a key the integration keeps, only to Apple's, Google's,
  Mozilla's and Microsoft's services), and a person who turned them on gets
  every notification of the house there instead of in the Home Assistant app.
- Every notification has its own page: a tap opens what it said, when and to
  whom, the device it is about, its buttons while they still work and a link
  to its page of Casa UI (`/casaui/notificare-<id>` in Home Assistant's app,
  the same page in the installed app).
- `casaui.notify` takes an optional `entity_id`, the device the notification
  is about, shown and opened from its page.

## 1.25.0 - 2026-12-02

### Added

- `casaui.notify`, an action for automations: a push notification in Casa
  UI's form (title, optional subtitle, Romanian pages), to people or phones,
  everyone with the companion app when none are named. Tapping it opens Casa
  UI on the page given in `page` (`ebloc`, `activitate`, `consum`,
  `securitate`, `notificari` and more), and `level` makes it quiet
  (`passive`) or pierce Do Not Disturb (`critical`). Whatever an automation
  does, it sends at most 10 in 10 minutes for the whole house and the same
  one once a minute; the rest is refused and noted once in Settings ›
  Notifications › History.
- e-bloc.ro fires `casaui_ebloc_new_payment` for each new receipt seen while
  Home Assistant runs (three at most at once), never for the receipts already
  there at a start, so an automation can announce a payment without being
  fooled by a restart.

### Changed

- A notification of Casa UI's rules opens the activity sheet, and the test
  notification opens Settings › Notifications, instead of only the app.
- The addresses `/casaui/<page>` open that page of Casa UI. Once opened,
  Home Assistant's address goes back to `/casaui`, so a second notification
  to the same page opens it again.

### Fixed

- After a restart of Home Assistant, the e-bloc.ro payment automation sent
  one empty notification per receipt ever paid (188) to every phone. It now
  listens to `casaui_ebloc_new_payment` and sends through `casaui.notify`.

## 1.24.1 - 2026-12-02

### Added

- An event can be moved to another calendar from its editor: choose the
  calendar and save. It is added to the new calendar and deleted from the
  old one; if the old one refuses the deletion, the editor says so. An
  event that repeats stays in its calendar, and the editor says why.

## 1.24.0 - 2026-12-01

### Added

- Events can be added, changed and deleted from the Calendar sheet (Home's
  calendar card and More › Calendar): "Add event", or tap an event. An
  iCloud calendar (Home Assistant's CalDAV integration, which only adds
  events) is changed and deleted by Casa UI itself, over the CalDAV
  connection Home Assistant already holds. For an event that repeats, the
  change or the deletion is for that one occurrence or for the whole series.
- A calendar Home Assistant can only read (holidays, a subscribed calendar)
  says so on the event, with nothing to change.
- Every event shows which calendar it comes from: a dot in the calendar's
  colour (Home Assistant's calendar colour) and its name, on the Calendar
  sheet and on Home's calendar card, with a legend of the calendars.

## 1.23.5 - 2026-12-01

### Changed

- The theme, the background, Home's look (weather scene, drops, tiles) and
  the menu entries left out now follow the account: every phone, tablet and
  address shows Casa UI the same way. A device that connects takes the
  account's look; the first device with a look of its own gives it to the
  account, and a new, untouched device never overwrites it. Wall tablet
  settings stay on the tablet.

### Fixed

- The history sheet no longer slides half off the screen on a phone, and it
  reads in your language: automation triggers, remote buttons and Home
  Assistant starting or stopping are worded, Zigbee's raw reports are left
  out, moments show in local time and updates say up to date or update
  available.
- Settings > Screens > a device: the name and status take the whole width on
  a phone, with the Message and Reload buttons under them.

## 1.23.4 - 2026-12-01

### Fixed

- The baby monitor (Bebe) and the devices' own cameras play in the installed
  app too, not only inside Home Assistant's panel, so Bebe is back on Home
  there. The installed app signs the camera socket with its own session; the
  player files are the same ones the panel uses.

## 1.23.3 - 2026-12-01

### Fixed

- A supplier's "send the meter index" button (Hidroelectrica România's
  "Trimite index energie electrică") now has the index field next to it.
  The typed index is stored in the helper the button sends, then sent. While
  the supplier's reading window is closed the button waits and the sheet says
  when the window opens; an index lower than the last accepted one is not
  sent, and a missing helper is named.
- When Home Assistant refuses a scene, script or button, the sheet shows
  Home Assistant's own reason instead of a generic "try again".
- Contract, meter and invoice numbers in a device's readings are shown as
  written ("8001316650"), no longer grouped like a quantity.
- The weather forecast is no longer asked for while the weather entity is
  unavailable (a template weather such as MotoMeteo while Home Assistant
  starts), which logged "did not match any entities" errors. It is asked for
  as soon as the entity is back.

## 1.23.2 - 2026-12-01

### Fixed

- The installed app no longer zooms in by itself on iPhone. Typing the
  password on the sign-in screen zoomed the page (iOS does that for fields
  under 16px) and it stayed zoomed, so the guide after it was cut off at the
  edges. On touch screens every text field is now at least 16px.
- The installed app speaks the Home Assistant user's language (their profile's,
  else the server's) instead of the phone's, and opens in it the next time,
  sign-in included.

## 1.23.1 - 2026-12-01

### Fixed

- Casa UI's own address showed Home Assistant's login page instead of the
  app. Home Assistant starts its web server before custom integrations load,
  so the redirect from 1.23.0 never took effect outside tests. Home
  Assistant's own pages (its interface, its login page and its onboarding)
  now carry the redirect themselves, from the moment the integration loads,
  with no restart needed.

## 1.23.0 - 2026-12-01

### Added

- Casa UI's own address: hostnames named in the integration's options
  ("Casa UI's own addresses", for example casaui.bluemouse.cc) open the
  installed app instead of Home Assistant. A page opened there (the address
  typed, a link, the app starting, Home Assistant's own login page) lands on
  /casaui_app/; the API, the websocket, the sign-in the app uses and Home
  Assistant's pages inside a frame pass through. Changing the names applies
  at once; the very first time, after Home Assistant's next start.

## 1.22.0 - 2026-12-01

### Added

- Casa UI as an app of its own, at /casaui_app/ on Home Assistant's address:
  its own sign-in screen (user and password, then the authenticator code
  when the account has one, in Casa UI's look and language), so Home
  Assistant's login page never shows. Signing out, or a session Home
  Assistant refuses, brings that screen back.
- It installs as an app (Chrome, Edge, Android, and "Add to Home Screen" on
  iOS): its own manifest, Casa UI's icon in every size including a maskable
  one for Android and the iOS home screen icon, and a window of its own.
- It starts without a network: a service worker keeps the app's files and
  serves them when the house cannot be reached. Home Assistant's API, its
  sign-in and its sockets are never cached.
- A new device that signs in there skips the setup's address and sign-in
  steps; one that already finished the setup keeps it.

### Fixed

- A reload of any page under /casaui_app/ opens the app instead of a 404.

## 1.21.2 - 2026-12-01

### Security

- The assistant's administration tools refuse Home Assistant's password
  commands (config/auth_provider/...), like the other credential commands.
- A YAML file that is a link to secrets.yaml or into .storage is refused like
  the file itself.
- Passwords, tokens, keys and codes in a command's payload are written as
  "***" to the administration audit and the log.
- Two file writes from the assistant no longer overlap; each waits for the
  other's configuration check.

### Fixed

- The assistant's backups of changed YAML files keep the latest 50 writes
  instead of growing forever.
- casaui_ha_problems lists only the open repairs (raised since the start and
  not ignored); the others are counted in repairs_hidden instead of burying
  the ones that need doing.

## 1.21.1 - 2026-12-01

### Fixed

- The assistant's administration tools name the Casa UI integration, so Home
  Assistant no longer warns at start that they provide an LLM tool "without
  an integration".

## 1.21.0 - 2026-12-01

### Added

- Settings › Home Assistant › Energy: the sources the Energy dashboard counts
  and the devices it follows one by one, added from the energy sensors not
  counted yet and removed here. Sources themselves are still edited in Home
  Assistant's own page, opened inside Casa UI.
- Settings › Home Assistant › Network: the address Home Assistant is reached
  at from home and from outside, and the network adapters it listens on
  (automatic, or chosen one by one).
- Settings › Home Assistant › Voice: the voice assistants, which one answers
  by default, and what the voice may read and control, entity by entity or
  all those found by a search at once.
- Settings › Home Assistant › Developer tools: every state with its
  attributes, running any action with its data (JSON or "key: value" lines)
  and its answer, rendering a template, checking the configuration,
  reloading YAML and restarting (only once the configuration is valid).
- Through the Casa UI integration (casaui/ha/energy*, casaui/ha/network*,
  casaui/ha/voice*, casaui/ha/template, casaui/ha/action, casaui/ha/server),
  administrators only; the panel bridge passes each only in its documented
  shape.

## 1.20.1 - 2026-12-01

### Added

- An assistant connected through Home Assistant's Model Context Protocol
  Server can now administer Home Assistant for an administrator, so nobody
  has to open Home Assistant for it: casaui_ha_commands and casaui_ha_command
  run Home Assistant's own commands (integration entries, the Marketplace,
  the registries), and casaui_config_file_read and casaui_config_file_write
  change YAML configuration. Every write keeps the old file under
  .casaui/backups, and is undone when Home Assistant's configuration check
  finds a new error. Every change is written to .casaui/admin_audit.jsonl.
  secrets.yaml and .storage stay off limits; subscriptions are refused.

### Fixed

- e-bloc.ro: signing in from Settings no longer leaves an "Unclosed client
  session" error in Home Assistant's log, nor the warning that Casa UI closes
  Home Assistant's shared web session. The e-bloc.ro client now has a session
  of its own on Home Assistant's connection pool and closes it properly.
- e-bloc.ro: sensor.date_client keeps only the latest 24 rows of the
  portal's month-by-month list (the portal returns every month since 2010),
  and that list is no longer written to the history, so the recorder's
  "attributes exceed maximum size of 16384 bytes" warning is gone.
- The "connection to Home Assistant keeps dropping" report no longer counts
  the drops of the Home Assistant app in the background, or right after it
  comes back: the app closes its connection there on purpose.
- Updates centre: an update the Marketplace refuses because the integration
  was renamed (Gree A/C 4.x to 5.0) now says so in plain words, with what to
  do, instead of Home Assistant's English sentence.
- The assistant's Home Assistant problems tool also lists the repairs Home
  Assistant still stores but no longer raises, marked inactive.

## 1.20.0 - 2026-12-01

### Added

- Settings › Home Assistant › Integrations › Add an integration is drawn by
  Casa UI: every integration that sets up from the interface, found by brand
  or name, and its setup step by step (Home Assistant's own steps and words,
  in the reader's language: forms, choices, a page to sign in outside, a
  wait). A step with a field Casa UI does not draw yet, such as a map or an
  area, opens Home Assistant's own dialog for that integration inside Casa UI.
- The devices Home Assistant found on its own are listed on the same page,
  to set up or to ignore.
- Settings › Home Assistant › Users: the accounts that sign in, added,
  renamed, made administrator or not, allowed only from home, switched off,
  given a new password (by the owner) and deleted. The owner and one's own
  account stay active administrators, as in Home Assistant.
- Settings › Home Assistant › Backups restores a backup here: everything it
  holds, or Home Assistant's settings and history only, with the backup's
  password when it has one.
- Through the Casa UI integration (casaui/ha/flow_*, casaui/ha/user*,
  casaui/ha/backup_restore), administrators only; the panel bridge passes
  each only in its documented shape.

## 1.19.1 - 2026-12-01

### Changed

- e-bloc.ro moved out of the Settings list into a section of its own,
  Settings > Accounts and services, where the outside accounts of the house
  are gathered: each provider is one row with how it is doing (how many
  apartments, or how many need a new password) and opens its own page. More
  providers will join it there. e-bloc.ro is no longer listed under
  Settings > Home Assistant; its old address leads to the new page.

## 1.19.0 - 2026-12-01

### Added

- Settings › Home Assistant has a new group, The house in Home Assistant,
  drawn by Casa UI for administrators:
  - Scenes and Scripts: every one, run with one tap; Edit and New open Home
    Assistant's own editor for it inside Casa UI, with the way back.
  - Helpers: switches, buttons, numbers, lists of options, texts, dates and
    times, counters and timers, created, changed and deleted from a form.
  - Zones: created, moved, resized and deleted by their coordinates.
  - People: created, linked to their Home Assistant account and to the
    phones or trackers that say where they are, deleted.
  - General: the home's name, location, elevation, Home radius, units, time
    zone, currency, country and language.
- Through Home Assistant's own commands (input_*/*, counter/*, timer/*,
  zone/*, person/*, get_config, config/core/update), which the panel bridge
  passes only with the fields each kind takes; the writes are for
  administrators, on Home Assistant's side too.

## 1.18.0 - 2026-12-01

### Added

- Home Assistant's add-ons in Casa UI's Settings, for administrators on Home
  Assistant OS or Supervised: Settings › Home Assistant › Add-ons lists them,
  updates first, and each one starts, stops, restarts, updates (with a backup
  first if you want) and uninstalls from its own page. The same page sets
  start on boot, the watchdog and automatic updates, edits the configuration
  (checked by Home Assistant before it is saved) and shows the log. An add-on
  with a web interface opens it inside Casa UI, with the way back. The store
  lists every add-on of every repository, searchable, and installs one in the
  background. New integration commands casaui/ha/addons, addon, addon_action,
  addon_set, addon_options, addon_logs, addon_ingress, store and
  store_install; administrators only, through the Supervisor client Home
  Assistant itself uses.

## 1.17.0 - 2026-12-01

### Added

- Settings > e-bloc.ro (administrators): the building maintenance accounts
  are managed from Casa UI, without Home Assistant's integration page. Each
  apartment shows whether its sign-in works, what it owes and until when, its
  meters and whether the meter reading is open; Change password and Remove
  (with its sensors) are next to it. Add e-bloc.ro account asks for the
  portal's e-mail address and password and, when the account sees several
  apartments, which one to add. The same page is listed under Settings >
  Home Assistant.

## 1.16.3 - 2026-12-01

### Added

- An assistant connected to Home Assistant over Model Context Protocol can
  read the house's health without screenshots. The Casa UI integration
  registers a "Casa UI diagnostics" API for Home Assistant's Model Context
  Protocol Server with two read-only tools: `casaui_ha_log` (the errors and
  warnings since the last start, with tracebacks) and `casaui_ha_problems`
  (open repairs, integrations that failed, and pending or installing
  updates). Both answer an administrator only. A server set to expose every
  API offers it at once; otherwise pick it in the server's options.

### Fixed

- The Updates centre no longer looks like nothing happened. The result of
  Update all, and Home Assistant's reason when an install is refused, now
  show inside the window instead of on the System page it covers.

## 1.16.2 - 2026-12-01

### Fixed

- The Casa UI page in Home Assistant's Marketplace no longer slides sideways
  on a phone. The README had a long file path and a three column table that
  were wider than a phone screen; the path is shorter now and the optional
  integrations are a list.

## 1.16.1 - 2026-12-01

### Fixed

- The mode editor's Cancel and Save sit in a proper bar on the phone. The bar
  floated 5rem above the bottom of the screen on Settings pages, where there
  is no tab bar, so it landed over the "Starts by itself" card; it looked
  like the cards around it, so it read as part of that card, and Cancel and
  Save wrapped onto separate lines. Now it is opaque and lifted, sits at the bottom edge (above
  the tab bar only where one shows), and keeps both buttons on one line at its
  end, with "Unsaved changes" on a line above them.

## 1.16.0 - 2026-12-01

### Added

- e-bloc.ro is built into the Casa UI integration, in place of the community
  integration. Settings > Devices & services > Casa UI > Add e-bloc.ro
  account signs in with the e-mail address and password of www.e-bloc.ro and
  adds one apartment (an account with several asks which; each is added on
  its own). Every three hours it reads, per apartment:
  - `sensor.date_client`: the amount due in RON, with the account card as
    attributes (client code, people declared, last day of payment, the month
    shown, the oldest unpaid month, the meter reading window, whether the
    indexes were sent, the debts by month). These are the attributes the
    Consumption page already reads, so its building card works unchanged.
  - `sensor.ultima_zi_de_plata`: the last day of payment, as a date.
  - `sensor.plati_si_chitante`: the date of the last payment, with the
    latest 12 receipts as attributes.
  - one `sensor.index_<meter>` per meter (cold and hot water and gas in m³,
    electricity in kWh), with the previous and the new index and the
    consumption. Water and gas can go in the Energy dashboard.
  - `binary_sensor.citire_contoare`: on while the association collects the
    indexes, for a reminder automation.
- The action `casaui.ebloc_submit_index` sends a meter's new index while the
  reading is open. It refuses an index below the previous one and says why
  when e-bloc.ro refuses one (period over, account without the right, data
  being updated).
- A refused password does not stop Casa UI: that apartment's entities turn
  unavailable, a repair says so, and the apartment's Reconfigure takes the
  new password.

## 1.15.1 - 2026-12-01

### Fixed

- Settings > Home Assistant > Repairs opens again after a restart. A repair
  Home Assistant reads back from its storage carries its severity as plain
  text, which the integration did not expect: the page failed and the log
  showed "Error handling message: Unknown error" from `ha_admin.py`.
- Settings > Home Assistant > Add-ons no longer shows "404: Not Found". Home
  Assistant moved the add-ons (now called apps) from its own `/hassio` panel
  into Settings at `/config/apps`; Casa UI opens whichever address the
  installed Home Assistant has.
- In the Home Assistant phone app, the Home Assistant pages listed in
  Settings (Add integration, Add-ons, the full log and the rest) no longer
  stay on "Loading..." forever. Inside a frame the page asks the app for a
  sign-in that the app only gives the page at the top, so in the app Casa UI
  opens them in the app's own window instead. In a browser they still open
  inside Casa UI.
- The Home Assistant log no longer warns that the Casa UI integration "uses
  `device_registry.devices` as a mapping": the integrations list counts the
  devices the way newer Home Assistant expects, and reads a device's single
  config entry instead of the deprecated `config_entries`.
- Opening the repairs no longer logs "Failed to load integration for
  translation" for a repair left behind by an integration that was removed.

## 1.15.0 - 2026-12-01

### Added

- Every automation can be edited from Casa UI. One that Home Assistant keeps
  in a package or another YAML file (which Home Assistant's interface cannot
  change) now shows Edit too: the sheet says which file and line it is in and
  offers Move to automations.yaml, for administrators. The Casa UI
  integration then:
  - copies both files into `.casaui/automation_backups/` in the configuration
    folder (the newest 20 moves are kept);
  - takes only that automation's lines out of its file, keeping every other
    line and comment, and checks that the file loads as before without it;
  - writes it into automations.yaml the way Home Assistant's editor does,
    keeping its id or giving it one;
  - reloads the automations and checks that it runs from automations.yaml,
    and otherwise puts both files back and reloads again.
  An automation that uses `!secret`, `!include` or `!env_var` stays where it
  is, since a move would write the secret out in clear; the sheet says why.
- `casaui/ha/automation_source` and `casaui/ha/automation_move` websocket
  commands, administrators only.

## 1.14.1 - 2026-12-01

### Fixed

- Edit on an automation that Home Assistant keeps outside automations.yaml
  (a package, an `!include` or another YAML file) no longer shows "Resource
  not found". Home Assistant lets only automations.yaml be changed from the
  interface, so the sheet says so and links to Home Assistant's read-only view
  of that automation.

## 1.14.0 - 2026-12-01

### Added

- Home Assistant's own settings inside Casa UI, for administrators, so Home
  Assistant's screens are no longer needed for the usual checks. Settings has
  a Home Assistant row, and the Home Assistant entry of the menu opens it
  instead of leaving Casa UI:
  - Integrations: every integration with whether it works, why one did not
    start, how many devices and entities it brings; Reload, Disable, Enable
    and Delete (after a confirmation). Casa UI cannot switch itself off here.
  - Repairs: what Home Assistant asks to fix, in the reader's language when
    the integration has the words; Ignore and Show again, and the steps of a
    fixable one in Home Assistant's own page.
  - Notifications: the bell of Home Assistant, dismissed one by one or all.
  - Errors and warnings: Home Assistant's log since its last start, with the
    traceback, Copy and Clear.
  - Backups: every backup on every backup location, Back up now, Download
    (a link signed for one minute) and Delete.
  - Every other Home Assistant page (adding an integration, add-ons, scenes,
    scripts, helpers, people, zones, energy, voice, network, developer tools
    and the rest) opens inside Casa UI with the way back to Settings.
- The integration answers these through `casaui/ha/*` websocket commands,
  administrators only; the panel bridge passes them in their exact shapes.

## 1.13.3 - 2026-12-01

### Changed

- The calendar has a card of its own on Home, under the summary: the next
  three events of the week with their day (Today, Tomorrow, or the weekday)
  and time, and how many things are left on the lists. A tap opens the week
  and the lists. It replaces the calendar's small pill.
- Calendar is also an entry in More on a phone, and in the sidebar's tools on
  a tablet or a computer, so the week and the lists open from any page.
- A house with lists and no calendar keeps a "Lists" pill in the summary.

## 1.13.2 - 2026-12-01

### Fixed

- On a phone, Home no longer pans sideways under a finger. The pills under
  the weather kept their hidden title and detail outside the pill, where the
  pill sits in the strip, so the whole page grew wider than the screen. A
  page now only scrolls down; strips scroll inside themselves.
- The calendar pill on a phone's Home comes second in the strip, right after
  the warmth inside, so it shows without a swipe. With no event today it says
  "Nothing on the calendar today", and while the calendars are still being
  read it says so instead of guessing. A tap opens the week and the lists.

## 1.13.1 - 2026-11-30

### Fixed

- The update card in Settings also finds Casa UI's update when Home
  Assistant's Marketplace (HACS in Home Assistant from 2026.11) gives its
  update no release link or title, by the update's name.
- React Router 8.5.3, past the advisories published for 8.0 to 8.5.0
  (GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj). Both are about server-side
  rendering, which Casa UI does not use, but the release audit blocks them.

## 1.13.0 - 2026-11-30

### Added

- Casa UI updates itself from Settings. When HACS has a newer release, a card
  at the top of Settings says so, links its notes and installs it with one
  tap (HACS's own `update.install`). Then it asks to restart Home Assistant,
  restarts it, and reloads the page onto the new release once Home Assistant
  is back. A screen that was not the one restarting shows a Reload button
  when Home Assistant already runs a newer release than the page. Installing
  and restarting stay with an administrator; the integration is unchanged.

## 1.12.0 - 2026-11-30

This release also carries 1.11.1, which was never published on its own.

### Added

- Home has a Today card with the house's calendars and lists: what is left
  of today (all-day events first, then by time), the next event when today
  is clear, and how many things are left on the lists. Its sheet shows the
  next seven days of every calendar and every list, where items are ticked,
  added, removed, and the done ones folded away. It reads any calendar Home
  Assistant has, Local Calendar, Google or CalDAV (an iPhone's iCloud
  calendar, see the README), and any list (Shopping list, Local To-do). It
  uses Home Assistant's own `calendar.get_events` and `todo.*` actions, so
  the integration and the panel bridge are unchanged. A house without
  calendars or lists sees no card.

### Changed

- The automation builder says what it will do and does more of it. An
  entity is offered once per thing it can do or be: a door opens or closes,
  a person arrives home or leaves it, a light is turned on or off, a lock
  is locked or unlocked, a cover opened or closed, a thermostat set to a
  temperature chosen in the builder or turned off. Triggers on a state fire
  on that state only, not on any change, and conditions check a chosen
  state (home or away, day or night, armed or disarmed) instead of the one
  the entity happened to be in when it was picked.
- Conditions on the clock: between two times of the day (across midnight
  too), on workdays, at the weekend, or on days picked one by one. Home
  Assistant gets them as its own time conditions.
- Sunrise joins sunset among the suggested triggers, and the sentence of an
  automation reads as one ("When the hall motion detects motion, but only
  if it is night, then turn on the hall light"). Automations saved before
  keep their trigger, conditions and action as they were.
- An automation can do several things in order, each after its own wait
  ("turn on the hall light, then after 300 s turn it off"). Records keep
  their first action where an older Casa UI looks for it, so a screen not
  yet updated still lists them.
- Thresholds on measurements: a sensor with a number and a unit
  (temperature, humidity, power, light) can start an automation when it
  rises above or drops below a value chosen in the builder, for at least a
  while if asked, and a condition can check that it is above or below one.
  They are written as Home Assistant's numeric_state trigger and condition.
- Home on a phone fits in a screen or two. The cards under the weather
  (indoors, who is home, what needs attention, power, the family's day,
  today) are one row of pills that scrolls sideways, each opening its sheet
  as before. The house modes are one row of segments. The Lights panel
  shows only the lights that are on, each with its room, and every light
  by room after "Show all". Each room is folded to one row with its
  readings and how many devices are on; a tap unfolds its tiles, and the
  phone remembers which rooms were left open. Tablets and desktops are
  unchanged.
- The round, outlined icon on a tile is the button that switches the
  device, apart from the rest of the tile, which opens its detail.

### Releases

- A release no longer needs a tag pushed from a computer. When `main`
  carries a version that has no release yet, the Publish release workflow
  drafts it with the version's CHANGELOG section, builds and attaches
  `casaui.zip`, and publishes it only once the zip is there. It can also be
  run by hand from the Actions tab or the GitHub app.

## 1.11.1 - 2026-11-30

### Fixed

- Deploying from source: the health check after an install now fails, and
  the previous version comes back, when the new release refuses a document
  the house has stored (the shared dashboard, its versions or the app
  settings). Until now that answer was counted as a healthy one.
- Home with the weather scene no longer reports a "ResizeObserver loop"
  error in the browser each time the window or Home Assistant's panel
  changes size. The hero now tells the scene its new height in the next
  frame. This error had made the nightly real Home Assistant run fail
  since 1.10.0's weather scene.

### Changed

- The weather scene's moon is tonight's moon: full, half, a crescent or
  nothing at all, lit on the side it is lit in the sky (mirrored for a home
  south of the equator). Its phase is worked out from the date, to about an
  hour, and kept to Home Assistant's moon sensor where there is one.
- The bundle budget warns when everything a session could download passes
  4.5 MB (it was 5.6 MB; the build is about 4.0 MB since MapLibre left).
- `THIRD_PARTY_NOTICES.md` lists the 23 packages that are in the build
  today. The 38 that left it since 1.0.0 (the chart library and what it
  brought, among others), the Material Design Icons row and the image of
  the removed Irrigation page are gone from it.
- `docs/deploy-from-source.md` says what the script does with old backups:
  it keeps the ten newest after a deploy that passed its check.
- The Home Assistant layer of the integration's tests passes again, on the
  pinned Home Assistant and on the newest one (2026.10): a test whose
  sign-in had expired once its fixed date was in the past, a device field
  Home Assistant deprecated, and a route added after the web server
  started. Nothing changed in the integration itself, so this release
  needs no Home Assistant restart.

## 1.11.0 - 2026-11-17

### Added

- Kinds of appliance › "Appliances no kind recognises" edits every rule of
  what counts as an appliance, not only the plain page and the integrations
  left out: under Advanced, the Home Assistant domains that keep a device
  out (cameras), the controls that make an unrecognised device an
  appliance, and the ones that have pages of their own (lights, blinds,
  locks, the alarm, players), each with the devices of the house it decides
  now. Changes stay a draft with the appliances that would come and go
  listed, until Save; each changed list has its own Original.
- A Home Assistant entry in the menu, for administrators, after Settings:
  it opens Home Assistant's own settings in the same window (the way back
  is Back or Home Assistant's sidebar). It is not offered on a wall tablet.
- Devices › This device › Test the weather scene (administrators): a
  weather on the whole screen for 20 seconds with how smoothly this screen
  draws it, the result in the Casa UI log. A weather scene that stays slow
  on a screen is told to the log once, by itself.

### Changed

- The plain page switch and the integrations left out no longer save the
  moment they are changed: they go through the same draft and Save.
- A passkey made from now on shows "Casa UI" as the app's name in the
  system dialog, instead of "Home Assistant Dashboard". Passkeys made
  before keep working.

### Removed

- MapLibre and its React wrapper, which no screen has used since the map
  went away. Its stylesheet was part of every start: the main stylesheet
  goes from 0.21 MB to 0.13 MB, the cold start from 1.47 MB to 1.39 MB,
  and the whole build from 5.2 MB to 4.0 MB, with no assets/vendor folder
  any more.
- What the browser still read from releases before 1.0, the rest of what
  1.9.0 removed on the server side. The house has none of it left: every
  layout on the server is version 14, which 1.0 already wrote, and the TV
  settings hold neither the add-on's address nor its token. Gone are the
  migrations of the browser's layout copy from versions 1 to 13 (an older
  copy is left for the server's), the old background key and the Total
  White and Total Black backgrounds (shown as the neutral one), the
  rewrite of TV settings that still held the address and token, the
  menu aliases /example and /automation with the id "dashboard" and the
  old default menu, and the "detected" step of the first panel beta of
  the setup wizard (a journey left there is dropped: the wizard starts
  again, or is skipped in a browser that already holds a layout).
  The single passkey key those releases kept for every user is no longer
  read either: a browser that has not used its passkey since 1.0 adds it
  again, and the PIN works meanwhile. That key, the old alarm PIN and the
  old card codes stay out of backups and of the sync, and the last two
  are still deleted from a browser that holds them.

### Fixed

The 19 defects of the integration that its tests had recorded as known.
The integration changed, so this release needs a Home Assistant restart.

- Text to speech and local media play on a screen used as a media player
  also where Home Assistant does not know its own address (it serves https
  itself and no URL is set): a path on Home Assistant is signed and stays
  a path. What is no address at all (another player's own id, a bare file
  name, nothing) is refused in words instead of an error in the log.
- A command sent to a screen in the moment its page reloads is no longer
  lost: it goes to the request that took over, not to the one being ended.
- A radio or another stream that drops after it started is no longer an
  "Error handling request" with a traceback in Home Assistant's log. The
  player still sees the stream break off.
- A setup of Casa UI that fails in its last steps can be tried again from
  the integrations page without a restart: the sidebar entry it had made
  is taken back.
- Shared documents: one nested deeper than 64 levels is refused, where it
  used to leave the document unreadable on every device until a restart;
  a time is taken only in the form browsers read; "version": true no
  longer passes for version 1; a fingerprint followed by a line break is
  refused.
- House modes: a mode whose start could not be saved is not shown as
  running; a mode deleted while it runs is not put back as the mode the
  house is in; an action kind or a "from" mode that is a list or an
  object, and a temperature too large to be a number, are refused as
  invalid, and a stored file with such a kind is reported as damaged
  instead of failing the setup.
- Notifications: the buttons of a "stopped answering" notification about a
  device with several watched entities go on working while it is still on
  the phone, after the entity that sent it answers again; a battery that
  reports infinity is not a low battery and no longer stops the rules
  after it; a time written with the digits of another script is refused,
  in quiet hours and in a house mode's start time.
- A version, a page or a browser name that ends in a line break is
  refused in a report to the Casa UI log, so one report cannot break its
  record into several lines. The same for the id of a consumable and of a
  house mode.

## 1.10.0 - 2026-11-17

### Added

- The weather on Home: the top of the page is a live picture of the weather
  now, from its top edge down to just under the clock, fading into the page.
  Clouds drift, rain falls on three planes and slants with the wind, a storm
  flashes and sometimes shows a bolt, snow sways, fog moves, the moon and the
  stars come out at night; when it rains, drops sit on the glass, dry and run
  down. It follows Home Assistant's condition, the hour's precipitation and
  the wind, by day and by night. The clock, the temperature (larger, thin)
  and the readings lie on it in white, or dark on a bright snowy or foggy
  day.
- A line under the weather says what the next hours bring, from the hourly
  forecast only: "Rain stops around 17:00", "Rain likely from 21:00 (60%)",
  snow or a storm on its way, a grey sky clearing, a big drop in temperature.
- The wall tablet's screensaver can lie on the same weather: its background
  is now a choice of the photo of the day, the weather or plain. A tablet
  keeps the photo it had until the weather is chosen in its settings.
- Settings › Appearance, per device: the weather on Home animated, still or
  off (off keeps the band as it was), the drops on the glass, and how tiles
  that are on look.
- Actions on an appliance's page: buttons that call a Home Assistant
  service with fixed values, made without code. On a kind of appliance
  (Kinds of appliance › Actions) an action calls a part of the appliance, so
  every appliance of that kind gets it; on one appliance (Edit page) it can
  also start a script or a scene or press a button of the house, and the
  kind's actions can be left off that one. The service's fields come from
  Home Assistant, each action says who may press it (everyone, or
  administrators only) and whether it asks first, and the editor shows the
  exact call before it is saved. Locks, the alarm and the services that
  change the whole installation are never offered. Each action is checked
  again when pressed and says why when it cannot be sent.
- Eight more icons for kinds and actions: start, on and off, repeat,
  stopwatch, sun, moon, scale, bell.
- The line under an appliance's name can be changed without code. On a kind
  of appliance (Kinds of appliance › The card on the list) it starts from one
  of Casa UI's lines and is changed part by part: which part of the
  appliance it reads, its state or an attribute, said as text, on or off in
  its own words, a number with its unit and rounding, or a time; the words
  around it; and whether it shows always or only while something is on. The
  large number on the card is chosen the same way, the cards of that kind's
  appliances show the result as it is typed, and Original brings Casa UI's
  line back. One appliance can have a line of its own (Edit page), which may
  also read any entity of that appliance.
- Consumables: what an appliance replaces or refills, a filter every six
  months or the water its sensor reports, defined on a kind of appliance
  (Kinds of appliance › Consumables) or on one appliance (Edit page). Its
  page has a Consumables block with what is left, who replaced it and when,
  and Replaced, which anyone in the house may press (with Undo), or a day of
  their own. Once one is due the card says so and counts in Needs
  attention, and Activity has a notice for everyone (a new category,
  Consumables due, which Settings › Attention can turn off). The dates are
  kept by the integration and read by every screen at once from a new
  sensor, Casa UI consumables, which automations can use too.

### Changed

- A tile that is on keeps its plain surface and is outlined in its colour,
  with a soft light around it, its icon and its status in that colour; the
  Lights panel's cards on Home too. "Filled", in Settings › Appearance, keeps
  the look of before.
- Open blinds and covers have a colour of their own (teal) instead of the
  green of a running device.
- The appliance settings are now version 5 (they hold the actions, the
  household's status lines and the consumables). A screen still running an
  older Casa UI shows them but no longer changes them (hiding an appliance,
  a kind, "Edit page", the new appliance notices) until it reloads, so it
  cannot drop them.
- Casa UI's nine status lines are written as data instead of code. They say
  what they said, except in a few states no real device should be in: an
  empty value is no longer shown as 0 or as on, "unknown" and "unavailable"
  are no longer spelled out on the plain line and the feeder's, and auto-off
  minutes that are not a number are no longer "0 min".

### Fixed

- A device in Settings › Devices with one entity unavailable says "1 entity
  is unavailable" in English, French and Italian, not "1 entities".
- The panel no longer greets Home Assistant twice when the language loads
  before Home Assistant answers, which made it send all the states twice.
- The Security page names itself in the language chosen: the audit log
  entries made without an alarm panel say "Security" (Securitate, Sécurité,
  Sicurezza) instead of "Security Dashboard", and so do the passkey entries
  and the camera picker's description.

### Security

- One new thing a member of the house (not a read-only user) may change:
  the date an appliance's consumable was replaced, through
  casaui/consumables/replaced, for a device Home Assistant has and only
  that date. Everything else in Casa UI's shared settings stays for
  administrators, and so does forgetting a consumable's dates.

## 1.9.0 - 2026-11-12

### Added

- "Tipuri de aparate" (Dispozitive › Aparate, and a row under Settings ›
  Administration), for administrators: the kinds of appliance Casa UI knows,
  and an editor for each, with no code. It changes a kind's name and icon,
  how it recognises its appliances (requirements, hints and exclusions
  picked from what the house has, with the devices that fit shown as you
  edit and why), which entity plays which part, what the card says and its
  one action, and the blocks of the page with a preview on a real device. A
  copy of any kind starts a new one of the household's own. Nothing changes
  in the house until Save, which first says which devices would move to
  another kind; a kind from Casa UI keeps only what was changed and goes
  back to the original part by part or whole, or can be switched off.
- On an appliance's page an administrator can say which kind the device is,
  which wins over what it looks like.
- The rules for devices no kind recognises (show them with a plain page or
  not, which integrations are left out) are on the same page.
- "Editează pagina" on an appliance, for administrators: another name for a
  control or a reading, a few pinned on top, entities left off the page or
  moved to another group. Only that appliance's page in Casa UI changes;
  "Revino la pagina tipului" drops the changes.
- A new appliance is announced in Activity to administrators, with the kind
  it was recognised as; opening it, hiding it or ignoring the notice settles
  it. Devices already in the house are not announced.
- Undo and Redo in the editor of a kind, and a notice there when a later
  Casa UI changed a kind the household had changed, naming what stays the
  household's.

### Removed

- The Irrigation app and the app gallery it was the only app of, inherited
  from the project Casa UI started from and never used here: the page, its
  menu entry, its 335 texts in each language and its end-to-end spec. Saved
  menus that still name it lose that entry. What it had saved (its
  configuration in the shared document, a cached copy in the browser) is
  left in place and read by nothing; a reset of the dashboard clears the
  browser copy. With it goes the page's own read of Home Assistant with a
  pasted token, so the token surface contract lists one such exception
  less.
- The one-time imports of what releases before 1.0 saved: the shared
  documents in Home Assistant's frontend system data, the old schema names
  of the layout, its archive and an unfinished edit, the old key of the
  dashboard reset marker, and the browser keys named after the project
  Casa UI started from. The one house that ran those releases was imported
  long ago, and a new install has nothing to import. What the old keys
  still hold in .storage/frontend.system_data stays there, read by nothing;
  docs/update-and-rollback.md says how to clear it. The integration
  changed, so this release needs a Home Assistant restart.

### Security

- Name patterns in appliance profiles are limited to expressions without
  repetition, look-around or back-references: they are stored in the shared
  configuration and run on every screen, where a backtracking expression
  could hang the page that would fix it. Matching now ignores accents as
  well as case.
- A card's one-tap action is never offered on a lock, an alarm or a cover,
  whatever a profile says.

### Changed

- The interface texts are one JSON file per language in src/i18n/locales
  (en.json, fr.json, it.json, ro.json), a flat sorted list of key and text,
  instead of 53 TypeScript modules holding the four languages side by side.
  English is the reference (it was Italian): its keys are the keys, checked
  at compile time. A new language is a new file there, found by the build
  with no other change; a key it lacks is shown in English, so a language
  can ship partly translated. The setup wizard's and the Rooms page's texts,
  which had catalogues of their own, are in the same files. All 20,348
  texts were compared with what the app showed before: none changed. See
  docs/translations.md.
- The bundle budget counts one language (the largest) in the total, with a
  limit per language (warning 0.35 MB, limit 0.45 MB), since a screen
  downloads one; the total's limits are 5.6 and 6.2 MB (they were 6.2 and
  6.8 MB with the four languages counted).
- Ten more large files are put together from small ones, with nothing looking
  or behaving differently: the dashboard storage and its migrations
  (src/services/dashboard/), the layout persistence hook
  (src/hooks/dashboardLayoutPersistence/), the screen agent
  (src/compact/devices/agent/), the dashboard generator
  (src/services/generator/), the Home page, the system sensors, the house
  health model, the card capability registry, the irrigation cards and
  the Settings devices list. The cold start is 1.46 MB (1.45 before).
- ESLint holds a file to 400 lines of code, with no file exempt but tests
  and fixtures: the ones over it when the rule came are each put together
  from small files beside them. The direct connection hook keeps the
  sign-in, the renewal of the token and the REST call; its watchdog, its
  entity snapshots, its registry events and its socket commands stand in
  src/hooks/liveConnection/. No line that touches a session moved, and
  the token surface contract is as it was.
- The connection files hold only the connection: the turning of Home
  Assistant's states into card records left haLive.ts (953 to 429 lines)
  for haEntityMapping.ts and haAttributeReaders.ts, the bridge's message
  shapes and its list of allowed messages left the bridge hook (1298 to
  715 lines) for panelBridgePayloads.ts and panelBridgeAllowList.ts, and
  the areas, which both transports parsed with a copy each, are in
  haAreas.ts. Moved as they were; no line that touches a session changed.
  The token surface contract now names panelBridgeAllowList.ts as the
  home of the allow-list.
- The appliance kinds of Dispozitive › Aparate are profiles written as data
  (src/compact/equipment/profiles/builtIn) read by a small engine: weighted
  recognition rules, named slots for the entities each part uses, a status
  line preset, the card's one action and the page's blocks. The shared
  'equipment.appliances' document moves to version 2, which can also hold
  the household's own profiles, changes to the built-in ones, the profile a
  device is and what counts as an appliance (checked part by part when
  read; version 1 reads as is). See docs/appliance-profiles.md. Every page
  looks as before, checked by snapshots of a test house and on the real
  one, except for the two fixes below.
- A smart plug named after the litter box (or the feeder, or the fridge) it
  feeds is a plug again, with its power button and watts, instead of an
  empty litter box page: what a device has now weighs more than its name.
- A device no profile knows shows with the generic page when it has a real
  control (a switch, a valve, a button, a water heater…) and nothing that
  lives elsewhere (lights, blinds, locks, speakers), whatever its
  integration; before, only Tuya Local devices did. Its page has the power
  button of its main control and its readings large. Devices with only
  sensors stay out, as before.

- The Rooms, Settings and Media pages are put together from small modules
  instead of one large file each (4911, 2816 and 1145 lines before):
  src/pages/rooms/, src/pages/settings/ and src/pages/media/ hold one
  component per file, the state in hooks and the logic in pure, tested
  models; the page files only compose them. Nothing looks or behaves
  differently. The Rooms and Settings chunks grew by about 20 kB each
  (readable property names between hooks are not shortened by the
  minifier); the cold start is unchanged at 1.45 MB.
- The same for the Consumption page (src/pages/consumption/, with the
  consumption settings and the energy model split by responsibility under
  src/services/), the Profile page (src/components/settings/profile/) and
  the setup wizard (src/components/onboarding/experience/ and organizer/,
  one step per file, the journey in a pure model, ready to grow into the
  first-install configuration). The wizard's sign-in code moved unchanged
  into experience/useOnboardingSignIn.ts, which the token surface contract
  now names. Nothing looks or behaves differently.

### Fixed

- The appliance type editor offers the usual roles of Home Assistant
  (temperature, humidity, door and the like) even when no appliance in
  the house carries one yet; it used to list only those it found.
- An empty number field on an appliance page is no longer saved as the
  smallest value when the current value is not known.
- Mute, shuffle and repeat on a media card read what the player reports
  the way the Media page does, so a player that reports its mute only as
  an attribute can be unmuted from the card.
- In the Home Assistant panel a single late state no longer says
  "connected" while Home Assistant itself is still reconnecting.
- A fan tile on Home shows a command on its way, as a light or a plug does.
- A screen that stops being a device, or whose page goes away, sends no
  last state report (its sound pausing used to send one), and no longer
  leaves a listener on the window waiting for a tap to start the sound.
- A device's page in Settings colours its battery by the household's own
  warning level (a warning at it, an alarm at half of it) instead of fixed
  20 and 10 per cent.
- The setup wizard's scan no longer stays "busy" when it is cut short.
- The irrigation card's weekly bars mark today instead of always Thursday.

## 1.8.0 - 2026-11-08

### Added

- "Seen" for messages: a message sent to a screen shows a Seen button there
  instead of the close button, and the screen's card on Devices then says
  when it was seen ("„Masa e gata” · văzut la 21:58"), or that it was not
  seen yet. The integration gives every message an id
  (casaui/device/seen; the last message per screen, kept until Home
  Assistant restarts).
- A short sound with a message, on by default in the message dialog: two
  soft notes made in the browser, no sound file. A screen that has not been
  touched since it started may not be allowed to make sound; the message
  then shows silently.
- The cause of each drop in a screen's connection log: Home Assistant
  restarted, the network dropped (several screens went quiet within a
  minute and a half, as with the router's 05:00 restart), the page was
  hidden or the screen off, it was reloaded from afar, or unknown; and
  "came back by reloading itself" when the in-page recovery brought it
  back. The integration keeps 14 days per screen in a file of its own
  (.storage/casaui_device_log, casaui/device/log and casaui/device/note).
- The recovery switch of another screen, on its page under Devices: a
  connected screen says whether it reloads itself and takes the change at
  once (the `recovery` command and state key).
- The integration serves the same public build also at /casaui_app/, the
  path the installed app will live under (next release); nothing links to
  it yet. Like /casaui_static it serves only the built files, without a
  sign-in, and no dotfile or anything outside the frontend folder.
- A "Devices" page in the menu, right after Rooms (on a phone it takes the
  third tab; Security moves to More). Its Screens tab lists the tablets,
  phones and laptops running Casa UI: the connected ones as cards with what
  they show (screen, page, volume or what plays, battery, since when they
  are connected) and Wake, Message and Reload at hand, the others in a list
  with when they were last seen and Forget for administrators (also for all
  those offline over 7 days at once, never one Home Assistant has no date
  for). A screen's own page adds its connection over the last 7 days, from
  the integration's connectivity sensor (share of time connected, a strip
  per day, the outages over a minute), and how it recovers.
- One message to one screen or to all the connected ones, from the Devices
  page or a screen's page: quick phrases (four offered, more saved on this
  device), the recipients (offline screens greyed out, nothing is queued for
  them), "Wake the screen" (a wake sent first to a black screen or a
  screensaver) and "Stays until closed", with a preview of how it shows.
- The Appliances tab: the air conditioner, the TV, the litter box, the
  humidifier, the fan, the fridge, the pet feeder, smart plugs and the like,
  found from Home Assistant's registries and grouped by room, with what each
  is doing now, filters for what is on and what needs someone (a problem
  reported, an open fridge door, an appliance Home Assistant cannot reach),
  and Feed or Clean straight from the list. Each has a page with its main
  controls drawn for its kind (the AC's temperature, mode, fan, air
  direction and features with what they do; the TV's volume, apps and
  inputs, a remote that also takes the arrow keys, and closing its apps or
  restarting it; the litter box's readings, cleaning, automatic cleaning,
  the last 48 hours of visits and its calibration) and every other control,
  setting and reading of the device under it. Changes that are hard to take
  back (calibrating, emptying, restarting) are asked again. An administrator
  can hide an appliance from the list for everyone (Casa UI's shared app
  configuration, 'equipment.appliances').
- In-page recovery for the screens: a Casa UI device that has not heard
  from Home Assistant for two minutes asks the server for a static file and,
  once it answers, reloads the whole Home Assistant page around the panel,
  never while someone uses the screen and at most three times in half an
  hour. While the internet or Home Assistant is down it waits. A page that
  wakes up (shown again, unfrozen, back online) asks for its commands at
  once instead of finishing its retry wait. On by default, a switch under
  This device turns it off.

- "Today in the family" on Home and on the screensaver, where Home Assistant
  has the family calendar sensor (sensor.familia_azi): a glance card with
  today's birthday, name day or anniversary (and how many more), otherwise
  the next one and how far it is, or that nothing comes in the next 30 days.
  A tap lists today and the next thirty days, one icon per kind of occasion.
  The screensaver shows the same line beside the indoor temperature, with a
  switch of its own in the wall tablet settings, and the offline snapshot
  keeps today's words. A house without the sensor sees nothing new.
- A reading says when its sensor last reported: "Synced 12 minutes ago"
  under the temperature and the humidity of a room, and in the sensor's
  detail, a report of the same value included (a Shelly H&T wakes every two
  hours and finds the room as it was). Quiet for over 3 hours it turns amber,
  "Last signal 4 hours ago". It comes from the integration's new read-only
  command casaui/entity/last_reported, since the state stream leaves
  Home Assistant's last_reported out, so it shows once Core has restarted
  into this release.

- Automations made outside Casa UI (in Home Assistant's editor or in
  automations.yaml) can be edited too: their name, description and what
  happens when one starts while it runs, with an overview of what starts it,
  what it checks and what it does, and all of that as JSON under "Advanced
  editing". Home Assistant checks and reloads it on save. Home Assistant's
  own editor is one link away for the rest.
- The black screen of a camera stays on until a tap on the screen, the
  button in the camera's bar (white while it is on) or closing the camera
  view ends it. After a tap the picture stays; the screen does not go black
  again by itself. A key never ends it (a tablet's wake key fired whenever
  someone walked by), and the volume keys still work under it.
- A press on the music in a camera's bar (or on "Music" while nothing plays)
  opens the player over the picture: what plays, where to play and every
  station, as on the Radio page. It stands in the middle of the picture,
  between the camera's title and its bar, up to 46 rem wide, and its X (or
  Escape) brings the whole picture back.
- The baby monitor, and a device's camera watched from another one, end in
  a slim bar under the picture: the music that plays in the house (cover,
  title, previous, play or pause, next, and the volume on a wide screen),
  and a "Black screen" button that turns the screen black while the baby's
  sound and the music go on; a tap brings the picture back. It is the same
  black screen another device can ask for, so Home Assistant's screen sensor
  says "black" either way. The music in the bar follows the wall tablet
  setting it had; the black screen button is always there.
- The devices with Casa UI open have their own place in Settings: "Casa UI
  devices" lists them, and each one opens on a page of its own, with what it
  says about itself and what can be sent to it grouped by screen, sound,
  pages, message, camera and the device itself. Wall tablet mode keeps only
  its own settings.
- More can be asked of a device from another one:
  - a black screen ("Wake", or a tap on the device, brings the page back). A
    page cannot turn the backlight off, so the screen is black, not off;
  - a dark layer over the page, up to 90 percent, in place of a brightness
    the page cannot reach;
  - no touches for 30 seconds, a minute or five; it unlocks by itself, or
    from afar before that;
  - a message that stays on the screen until someone closes it;
  - mute, and pause, resume or stop for what plays on it;
  - Radio, Security and Consumption among the pages to open;
  - a new name, which the device takes as its own.
- A device can stop saying on its screen that its camera sends: a switch next
  to "Let this device's camera be watched", on the device itself and nowhere
  else. The system's own camera indicator is not Casa UI's to hide.
- Home Assistant's screen sensor of a device knows the black screen.
- Radio can play on any Casa UI device that is open, not only on those
  already set up as Music Assistant players: the others are offered among
  "Plays on" and become players the first time they are chosen, from any
  device. Before, a device could only be set up from the device itself.
- The screensaver darkens the photo in the corner behind the clock, the way
  a film poster darkens behind its title, so the time reads on any picture.
  Settings > Wall tablet > "Darker corner behind the clock": none, soft
  (the default) or strong.
- While music plays, the screensaver shows its player in place of the
  weather and the home: the cover, the title, the artist and where it
  sounds, with previous, play or pause, and next. A press on them leaves the
  screen asleep. This device's own player comes first (the radio it plays
  itself included), then any music player in the house; televisions are left
  out. A player paused from there stays for ten minutes. Settings > Wall
  tablet > "Player on the screensaver": off, this device, or the whole house
  (the default).
- The baby camera has the same player in one row under the picture, never
  over it, with the volume: what plays in the house can be turned down or
  stopped without leaving the baby. It shows only while something plays, and
  has its own switch in Settings > Wall tablet, which holds on this device
  with or without wall tablet mode.

### Changed

- Casa UI starts with less to download: 1.45 MB before Home is drawn instead
  of 1.87 MB, and 0.32 MB for the first file instead of 0.60 MB. The setup
  wizard, the detail sheets, the Activity inbox and the animations are no
  longer part of the start: the sheets and the inbox are fetched while the
  screen is idle right after, the animations just after the first render
  (until then things appear without animating) and the wizard only on a
  browser that has not been set up. The Home page downloads together with
  the shell instead of after it. The wall tablet screensaver stays in the
  first download, so it shows even when the network is down. The bundle
  budget now also checks the cold start.
- The trend lines on Settings › System (processor, latency) are drawn as
  plain SVG; the chart library behind them (recharts, about 0.45 MB with what
  it needs) is gone from the app and its dependencies.
- "This device" (this browser as a screen, its camera) and wall tablet mode
  moved from Settings to Devices › This device; Settings keeps one row that
  leads there, and the old addresses (/settings/tablet,
  /settings/casa-devices and a device under it) open the new pages. The
  remote Reload of a screen now reloads the whole Home Assistant page around
  the panel, which is what cures a parent page kept from before an update.

- The Media page's player is drawn as music apps draw theirs: the cover
  large with its colours washed behind the card, what plays in large type, a
  thin seek bar with the time gone and left, shuffle, previous, a large play
  button, next and repeat, and the favourite, similar tracks and the queue as
  quiet buttons beside a thin volume slider. Side by side on a tablet, one
  column on a phone. A player that gives no title, cover, length or volume
  simply shows none, instead of a line saying so.
- On a phone (and a tablet held upright) the room is chosen from its name in
  large, between buttons for the room before and after it; the name opens
  every room as big buttons, with the floor at the foot of the list. It
  replaces the row of room chips a thumb had to scroll and hit. A wide screen
  keeps the chips.
- A room takes less room. Its panels are smaller (less padding, a reading's
  value and last day in little height, an appliance's set point, buttons and
  modes lower), an appliance's options, settings and readings fold under
  "More (n)", and a section with nothing in it (no climate, no security) is
  shown only while the page is edited, where it offers to add devices.
- Home's weather band takes far less height on a tablet, so the lights under
  it stay in view: a smaller clock and weather, the next hours beside them
  rather than in a row of their own, and the readings and the service's
  extras as one line of small pills (a reading shows its icon and value;
  its name is read out and shown on hover). Phones keep their layout.
- A watched device no longer shows the red "camera is sending" notice by
  default. The switch for it, on the device itself, is now off to begin with
  and turned on where the notice is wanted. The device's own system camera
  indicator shows regardless; Casa UI does not touch it. A device already set
  up keeps whatever it had, so its switch is turned off once to drop the
  notice.
- A recovered Home Assistant connection no longer leaves a notice in the
  Activity inbox. One was added on every reconnection, so a connection that
  flapped filled the inbox with "Home Assistant reconnected" lines. The
  "reconnecting" notice still shows while it is away, and a reconnection that
  fails or a session that expires still raises its alert.
- Media opens on a player: the cover in large, the title and the artist
  under it, the position, the controls and the volume, all on the first
  screen of a phone. Beside it on a tablet, under it on a phone, are the
  players of the house: the ones that play first, each with its own pause
  and volume on its row, then the ones that rest, and the unreachable ones
  named in one line. What sounds on another device can be turned down or
  paused from here without leaving what this device plays.
- A tap on a player only shows it in large. It used to take the music along
  when the tapped player was free, so looking at the kitchen moved the queue
  there. The music now moves only when asked: a resting Music Assistant
  player shows "Move here what plays on ..." while another one plays.
  Becoming a player ("Play on this device too") no longer brings the music
  along either.
- The radio this device plays itself shows as the page's player, with its
  stop and its volume, and has a row among the players; before, only the
  small player at the bottom of the screen showed it.
- Podcasts have their own tab in Media, beside Now, Library and Radio; they
  are no longer one of the kinds to pick inside the library.
- On the Radio page this device is one choice, not two. A device that is a
  Music Assistant player was listed twice, as "This device" (the page's own
  sound, which no other device could see or stop) and again under its name.
  "This device" now plays through that player, so what it plays shows on
  Media, on the other tablets' screensaver and under the baby camera, and
  can be turned down or stopped from any of them. A device that is no player
  still plays through the page itself. A choice of "This device" made before
  follows the device to its player.
- The cover a player shows in large (Media, the screensaver) is fetched at
  512 pixels; lists and grids keep the 256 pixel one. The integration serves
  no other size.
- Nothing on the screensaver moves any more. The clock used to shift a
  little every minute and the photo to drift, against burn-in; both are now
  off unless "Slow movement" is turned on in Settings > Wall tablet, for a
  screen that keeps a still image.

### Fixed

- The deploy health check reads the Core log again. Core now writes the
  time zone after the time ("23:41:33.684+02:00"), which the check did not
  expect, so it matched no line and passed without looking. And where
  Supervisor breaks off a long read of the log, as it does at a damaged
  journal entry, the check reads fewer lines (5000, 2000, 1000, then 500)
  and says so, instead of failing and rolling a good deploy back.
- On an iPhone, a room no longer leaves a tall empty space under its panels
  after "More" of an appliance was opened and closed: Safari kept the height
  the panel had while open. Where only one column fits, the panels are now a
  plain list.
- A room's header line no longer says "No temperature sensor" above the
  room's temperature: it reads the sensors its panels show, and where the
  room has none, the temperature its air conditioner measures.
- Climate modes keep their words whole ("Dezumidificare", not "Dezum
  idificar e"): as many per row as fit, three on a phone, five on a tablet,
  icon over label in a room's panel too.
- A Gree air conditioner's speeds and louvre positions are translated
  ("Mediu-ridicat", "Oscilare completă", "Fix sus") instead of shown as
  Home Assistant names them.
- "More" under an appliance spans the panel, its arrow at the end, and an
  air conditioner's panel no longer repeats the room's temperature its
  header already gives.

- Only a touch on the screen ends the black screen. A tablet's own keys (the
  wake key its presence or proximity sensor sends when someone walks by)
  lit it up again and again; keys now pass the black screen without waking
  it.
- The black screen stays black until someone ends it: the volume and media
  keys of a tablet (turning the baby's sound up) no longer end it, it comes
  back after a reload of the page (the baby player's last resort, an update,
  Home Assistant coming back), and a page that is not a Casa UI device no
  longer drops it whenever it draws again.
- The baby monitor recovers a frozen picture on its own, in seconds. When the
  stream died (a Home Assistant restart takes go2rtc with it), the picture
  stayed stopped behind the "image stopped" badge until the player's own
  last-resort page reload three minutes later, or a manual refresh. It now
  rebuilds the player after about 25 seconds without a live frame, a clean
  reconnection to go2rtc with no page reload. The panel bridge keeps
  reconnecting on its own as before, so a frozen picture no longer needs a
  refresh.
- The Close button on another device's camera clears the phone's status bar
  and rounded corner instead of tucking under them, with a shadow so it reads
  over any picture, as the baby monitor's Back button already did.
- Back on the baby monitor works at the first press after a load straight
  onto it (its own panel, a reload while it showed). The app underneath
  started only at that press, found the monitor in what it had kept for a
  reload and opened it again; the second press worked. A wall tablet did
  this every time.
- The irrigation app saves from inside Home Assistant. Saving a zone's
  schedule, and the rain sensor switch, which saves every zone again, asked
  for a token the panel never has and answered "token missing". Both now go
  through the connection, as the automation editor's save does: the rain
  sensor switch rewrites the automation of every zone that drives a valve,
  and a user who may not manage automations is told so before anything is
  sent.
- Outside the panel, a request to Home Assistant's automation storage no
  longer goes out with an access token that has run out. Home Assistant
  records such a request as a failed login. The token is now renewed when
  less than a minute of it is left, and once more after a refusal, before
  the request is tried a second time.
- A pasted token that stops working no longer signs out a session kept in
  the same browser. Only a connection that was built from that session
  forgets it.
- The relay that plays sound on a Casa UI device hands on sound and video
  only. It answers from Home Assistant's own address without a sign-in, and
  it used to hand on whatever a source answered, a web page included, which a
  browser would then have run as one of Home Assistant's own. Anything else
  is now refused, and what passes is marked so that a browser neither runs it
  nor takes it for another kind of content.
- A source that compresses its answer is relayed whole. The relay handed on
  the unpacked bytes under the length of the packed ones, so only the
  beginning arrived.
- A command sent to a device right after its page closed or reloaded is no
  longer lost. The request the old page had left waiting took the command
  and answered it to nobody, while its sender was told the device was online.
- A notification about an open cover or valve offers its Close button. The
  check for what a cover can do never passed for a live entity.
- A device with two watched entities is reminded again when its rule says so,
  and comes back after a snooze. Each entity took the other's earlier report
  for a fresh one, so the device was reported once and never again.
- A house mode that turns all the lights off and then one on again leaves
  that one on. Whether a device needed a call was decided from the house as
  it was before the mode ran, so a later action skipped what an earlier one
  was about to change; the same held after a scene or a script.
- A dashboard edit that did not reach the disk is no longer answered as
  saved. Home Assistant logs a failed write and carries on; the edit then
  lived in memory until the next restart and was gone after it.
- One malformed error report no longer costs the others sent with it, and a
  report built to be slow to check no longer holds Home Assistant for a
  second or two.
- A device no longer shows as offline after an update until someone reloads
  the Home Assistant page. When only Casa UI was reloaded (a reload asked
  from another device, or the one Casa UI does by itself after an update),
  the Home Assistant page around it was still the old one and refused what
  the device said about itself, so the device stopped being one. It now goes
  on with what that page knows. Until that page is reloaded, the device does
  not report its dimming or its touch lock. Music that played on it before
  the reload is asked for again.
- A clean install builds again. The build and four scripts import esbuild,
  which was only there because Vite brought it, and npm 11 no longer puts it
  where they look. It is now named in package.json, a test fails when an
  import is not declared, and the install steps say `npm ci`.
- The dependency audit passes again (source-map-js 1.2.2).
- A message sent to a device is seen whatever its screen shows. It was drawn
  among the page's notices, which sit under the baby monitor and the
  screensaver, so on a wall tablet it was usually never seen. It is now drawn
  over everything, for twelve seconds, or until closed when sent to stay.
- On Media, a tap on a player that rests shows it. While another player was
  playing or paused (a television left on pause, say), the tap did nothing.
- When a browser holds a device's sound back until the page is touched, any
  touch or key now starts it, also the one that wakes the screensaver. The
  notice asking for that touch sits under the screensaver and the baby
  monitor, so on a wall tablet it was easy to miss.
- A device's camera starts when it is asked for. The viewer used to ask
  go2rtc for the picture before the device had begun to send, got an error
  ("streams: unknown error") and did not try again. It now waits until the
  device says it sends, and the device says so only once its picture has
  reached go2rtc.
- A device's camera picture is lighter to send: 960 by 540 at 15 frames a
  second, at most 1.2 Mbit/s, as H.264 where the browser can (tablets encode
  it in hardware). 720p at the camera's full rate made a wall tablet's picture
  stutter and fall behind.

### Changed

- The first-run setup inside Home Assistant no longer offers "Configure
  manually", and no longer moves to the address step by itself when the page
  around it is slow to answer: it keeps looking for that page and asks it
  again. Inside Home Assistant that page is the only way in.
- Inside a frame Casa UI never reads, creates or deletes a session stored in
  the browser. It starts and finishes no sign-in there, "Log in again" on the
  connection notice tries the connection again, and Settings shows no "Sign in
  with OAuth". A frame that is not Home Assistant's panel connects with a
  pasted token only. This comes before Casa UI as a page of its own, which
  will keep its session in that storage.
- Outside the panel the connection now behaves as the panel's does. It
  refuses the message types the panel refuses before anything is sent, a
  command Home Assistant refuses carries Home Assistant's own words, a request
  gives up after 15 seconds, and states pass the same two checks before they
  are shown.
- Three more contract tests run with every `npm run verify`: the panel script
  and the app allow exactly the same message types; real messages are sent
  through the direct connection and its socket is watched; and tokens,
  sign-in, sockets and Authorization headers stay in the files named in
  `scripts/token-surface-contract.mjs`.
- The limit on the build's total size is 6.8 MB (it was 6.0 MB, and the
  devices' own pages crossed it). The limit on what every start downloads
  first stays where it was.

## 1.7.1 - 2026-10-06

### Fixed

- A page or the screensaver sent to a device that shows the baby monitor now
  shows: the baby monitor makes room for what was asked by name. Before, the
  page changed underneath it and the screensaver was held back, so nothing
  seemed to happen. The idle screensaver still never covers the baby monitor.
- Settings > Devices says when a device shows the baby monitor.
- The camera player's harmless teardown error is no longer logged as a crash
  at every restart (its script address carries a version the rule missed).
- The device registry is read the way Home Assistant 2026.9 asks.

## 1.7.0 - 2026-10-06

### Added

- A device's own camera can be watched from another device (Settings >
  Devices > "Watch the camera"). The browser sends the picture to go2rtc over
  WebRTC, into a push stream an administrator chose for that device (a stream
  go2rtc.yaml lists with no source); the viewer plays that stream. Picture
  only, no sound.
- It is allowed on the device itself, never from afar: a switch under "This
  device" asks the browser for the camera once. Only an administrator can ask
  a device to send, the camera sends only while someone watches (it stops by
  itself two and a half minutes after the last request), and the device shows
  a red notice over every page for as long as it sends. Home Assistant gets a
  "camera live" binary sensor per device.

## 1.6.1 - 2026-10-06

### Added

- A device comes back to the page it showed after a reload: an update of
  Casa UI, a restart of Home Assistant or of the tablet no longer turns the
  baby monitor (or any other page) back into Home. The page is kept in the
  browser and brought back when the reload comes within ten minutes; a wall
  tablet always comes back to its page.
- Another device can open the baby monitor on a device (Settings > Devices).

### Fixed

- A browser tab shown full screen is no longer reported as an installed app.

## 1.6.0 - 2026-10-06

### Added

- A device (a browser that opted in) tells Home Assistant more about itself:
  its battery and whether it charges (where the browser can read them:
  Chromium, on https), what its screen shows (the app, the screensaver, or
  something else), whether Casa UI runs installed, and its version. Each
  device gets a battery sensor, a screen sensor, and "connected" and
  "charging" binary sensors beside its media player.
- Settings > Devices shows all of that for every device, sets its volume, and
  can show or dismiss its screensaver from another device (`sleep` and `wake`
  join `reload`, `navigate` and `message`). The screensaver asked for this way
  shows even where wall tablet mode is off.
- Casa UI can be installed as an app. While its panel is shown, the browser's
  "install this site as an app" installs Casa UI (own window and icon, opening
  on the panel) instead of Home Assistant. Signing in and the connection stay
  Home Assistant's own.

## 1.5.1 - 2026-10-05

### Changed

- The screensaver's photo of the day is clearer: the dark layer over it is
  much lighter, and the clock, the date and the weather stand on a black
  shadow that fades out around them instead.
- The deploy script keeps the ten newest backups of earlier installs in
  `/config` and removes older ones, after a deploy that passed its health
  check.

## 1.5.0 - 2026-10-05

### Added

- The screensaver shows Bing's photo of the day behind the clock, a new one
  every day, darkened so the time and the weather stay readable. Home
  Assistant downloads it a few times a day at most and serves it itself
  (`/api/casaui/wallpaper/daily.jpg`, a public photograph, so without
  sign-in); tablets never contact Bing. Without it (no internet, an older
  integration) the screensaver stays plain. It can be turned off per device
  under Settings > Wall tablet.

## 1.4.1 - 2026-10-05

### Fixed

- Pinching with two fingers no longer zooms the whole page. The zoom outlived
  the view it was made on: a camera zoomed on a wall tablet left the
  screensaver zoomed too, with no way back. Scrolling is unchanged, and the
  camera player and the map still zoom their own picture.

## 1.4.0 - 2026-10-05

### Added

- A device a room knows by its buttons (a litter box, a feeder) is one panel
  at the top of the room instead of a tile per button: its actions side by
  side, then its switches, its settings and its readings, and whether the
  device reports a problem. An action is sent on the second tap, so a stray
  touch on a wall tablet does not start it.

## 1.3.1 - 2026-10-04

### Fixed

- The panels at the top of a room no longer leave empty space: they are laid
  out as columns that fill from the top (two readings stack beside a tall
  appliance), in as many columns as they fill across the page. A room with a
  single panel shows it in the page's first column instead of stretching it
  across.

## 1.3.0 - 2026-10-03

### Added

- A room's page opens with what the room measures and with its appliances,
  each with its controls in place: the temperature and the humidity with
  their last 24 hours, then the air conditioner, the fan, the humidifier, the
  water heater, the vacuum and the covers of the room. Each appliance shows
  what its detail shows (the main control, its own switches and settings, its
  readings) and opens its full detail from the arrow. A room sensor is
  preferred over an appliance's own probe for the room's readings.

### Changed

- The appliances drawn at the top of a room are no longer repeated as tiles
  in "Climatizare" and "Alte dispozitive"; a column they emptied is left out.

## 1.2.2 - 2026-10-03

### Changed

- "Continuă cu piese asemănătoare" on the player card now does what a
  streaming service's own radio does: turned on, what comes after the track
  that plays is replaced by tracks like it (Music Assistant's radio mode,
  from the provider the track comes from), and the queue goes on when it
  would run out. "Redă piese asemănătoare" in an item's menu starts the same
  from a track, an album, an artist or a playlist.

### Added

- Settings › Aspect › Meniu: the optional parts of the app (TV, Securitate,
  Consum, Automatizări, Irigație) can be left out of the menu, on this device.

### Fixed

- Renaming a device from its detail sheet also renames the Home card that
  carries a title of its own, which used to keep showing the old name; the
  layout is published at once, or joins the edit session while editing.

## 1.2.1 - 2026-10-03

### Added

- "Ascultate recent" in the music library: what was played last (tracks,
  albums, playlists, radios), the latest first, as Music Assistant keeps it.
- "Redă ce am ascultat recent" on the player card while it rests: the last
  tracks play again on the player the card shows.

## 1.2.0 - 2026-10-03

### Changed

- Media's first view is one player instead of a list of every player. "Se
  aude pe" on the card names this device and every player that answers;
  choosing another shows it and takes the music along when both are Music
  Assistant players and the other one is free. A player with nothing loaded
  invites to the Library or the Radio instead of listing missing readings.
  The lists "Celelalte playere" and "Indisponibile" are gone, and the header
  no longer counts players.
- The source and its choice share one row on the player card.
- A streaming account's entity (Spotify's) that repeats a track one of the
  house's players holds, playing or stopped, is not shown as a player.

### Added

- On the player card, for a Music Assistant queue: the track that plays as a
  favourite (a provider's track joins the library when marked), "Continuă cu
  piese asemănătoare" (Music Assistant's "don't stop the music": when the
  queue runs out it goes on with similar tracks), and the queue.
- A device's name can be changed from its detail sheet (administrators): the
  name is saved in Home Assistant's entity registry.
- A browser that plays as a device picks its music up again after the page
  was reloaded (an update, a refresh), when that happens within 10 minutes.

### Fixed

- A failed action shows Casa UI's own message instead of Home Assistant's raw
  error text on top of it.

## 1.1.3 - 2026-10-03

### Changed

- Home's weather band is more compact on tablets and desktops: the next
  hours sit beside the clock and the weather on a wide screen, and the
  readings (humidity, wind, rain, UV, sunset, sunrise) are one row under the
  extras, each on a single line. On a tablet the hours take a row of their
  own; the readings stay in one row and scroll sideways when they do not fit.

## 1.1.2 - 2026-10-03

### Added

- A mini player for music on every page, like the radio's: the track, where
  it sounds, the volume, previous, play or pause, next. It follows this
  device's Music Assistant player when it plays, else the player the library
  last played on; tapping it opens Media.

### Changed

- One card per speaker on the Media page: a Music Assistant player and the
  Home Assistant player it plays through (a Casa UI device, say) share a
  card, and a streaming account that only repeats a playing track (Spotify's
  own entity) leaves "Se redă acum" for the list of other players.

### Fixed

- Covers of Music Assistant players load when Casa UI is opened over https or
  from outside the house: they come through the integration's cover relay
  instead of Music Assistant's local address. A cover that does not load
  shows the player's icon, not its alt text.

## 1.1.1 - 2026-10-03

### Changed

- The Media page's now-playing card says where it sounds, as the Radio page
  does: "Se aude pe" with this device and every Music Assistant player, the
  current one marked; choosing another moves the queue there
  (`music_assistant.transfer_queue`). A player Music Assistant does not run
  shows its name and room there.
- A player comes before the streaming account that repeats what it plays
  (Spotify's own entity), so the headline card is the player in the room.

## 1.1.0 - 2026-10-03

### Added

- A browser with Casa UI open can be a device of the home: once its owner
  opts in ("Acest dispozitiv" among the music players, or Settings › Mod
  tabletă de perete › Acest dispozitiv), it shows in Home Assistant as a media
  player ("Casa UI Edge Windows") and plays in the page whatever is played on
  it: a Music Assistant queue, text to speech, an automation's sound. What it
  plays is fetched through Home Assistant, so it works from outside the house.
- "Acest dispozitiv" in the library's "Redă pe": the first choice registers
  the browser and adds it to Music Assistant's Home Assistant players, then
  the library and Spotify play in this browser.
- Settings lists the devices with what can be sent to each: a reload, a page
  to open, a message on its screen. Administrators can forget a device.

### Changed

- One sound per device: radio playing on this device stops when its media
  player starts, and the other way round.

## 1.0.5 - 2026-10-03

### Changed

- Radio is the third view of Media (Acum, Bibliotecă, Radio) instead of an
  entry of its own in the menu; the "Radio" chip among the library's kinds is
  gone, since the tab is right above it.

## 1.0.4 - 2026-10-03

### Changed

- The music page says where a search looks, before anything is typed: "Caută
  în" with the music providers by name ("Spotify, Radio Browser și
  bibliotecă") or "Doar bibliotecă". With a provider such as Spotify the
  catalogue is searched unless the device chose otherwise, and the search box
  says so ("Caută pe Spotify și în bibliotecă…").

### Fixed

- A player that does not answer in time (a TV that was off) is named in the
  notice, with the advice to try again in a few seconds, instead of "Music
  Assistant nu a pornit redarea".

## 1.0.3 - 2026-10-03

### Added

- The music search can look beyond the library: "Tot catalogul" searches
  what Music Assistant's providers offer (Spotify and the like), and the
  results open and play like library items. The choice is remembered per
  device. "Adaugă în bibliotecă" in an item's menu puts a find in the Music
  Assistant library (`casaui/music/library_add`).
- The deploy health check runs one catalogue search and says how many
  results came from beyond the library.

## 1.0.2 - 2026-10-03

### Changed

- Home's Lights panel fills the width on every screen: rooms flow side by
  side and wrap, each taking a share of the row in proportion to its lights,
  and the cards grow with the panel (taller, with larger names, on big
  screens). How many lights show before "Arată toate" follows the width (two
  rows' worth), so a desktop shows them all.
- The baby monitor has a status badge in the top right corner: green "LIVE"
  with the estimated delay while new frames keep arriving, amber then red with
  the seconds since the last frame when the picture has stopped.

## 1.0.1 - 2026-10-03

### Changed

- The baby monitor entry sits right after Home in the sidebar, rail and More
  sheet, and the sidebar fits short screens without scrolling.
- Home on tablets and desktops opens with one horizontal weather band (clock,
  greeting, weather, readings, hourly forecast) with the Lights panel right
  under it.
- The standby screen has layout, clock size, weather size and date options in
  Settings, and a larger weather block by default.
- The baby monitor's Back button is a clearly visible labelled button over the
  video.

### Fixed

- A known race in WebRTC Camera's own player (`video-rtc.js`, reading a
  removed SourceBuffer) is no longer reported as a Casa UI crash.

## 1.0.0 - 2026-10-01

The first public release, installable through HACS. It sums up what changed
since Casa UI started on 8 September 2026 (see NOTICE.md for its
origins); the beta entries below have the details.

### The journey so far

- Four complete languages, English, Romanian, Italian and French, with
  English as the default and locale aware dates, numbers and weather. Every
  page is reachable in every language.
- A compact interface instead of the glass one: Home generated from your Home
  Assistant areas as one grid of tiles per room, simple editing in place,
  details in a side or bottom sheet, one navigation per screen size, one
  Activity inbox, solid surfaces and the Geist typeface. The freeform card
  builder and the old panels are gone.
- Nothing invented: the demo mode and every source of made up device data
  were removed, so an empty house looks empty and a missing reading says so.
- Shared documents in the integration: the layout, its archive and the app
  configurations live in `.storage/casaui_*`, written with compare and set so
  two devices cannot overwrite each other's edits.
- New pages and features: Media and Radio with Music Assistant (stations,
  favourites, sleep timer, the music library and the queue), an optional TV
  page through Home Assistant, house modes with a select entity and an
  action, actionable notifications run by the integration, house health,
  energy from Home Assistant's statistics, wall tablet mode, a showcase Home
  with weather and lights, and compact details for every kind of device.
- Reliability: commands confirmed against Home Assistant, late confirmation
  for cloud devices, an entity store that re-renders only what changed,
  registries reloaded on Home Assistant's own events, client error reports in
  the Home Assistant log, and a deploy script that checks its own result and
  rolls back.
- Quality gates: strict TypeScript, ESLint without warnings, about 2,250 unit
  tests, a Playwright suite on an invented house, and a nightly run in a real
  Home Assistant container.

### Added in 1.0.0

- HACS support: `hacs.json`, a release workflow that builds `casaui.zip` (the
  integration with its built app) and attaches it with `SHA256SUMS`, and HACS
  validation in CI.
- An options flow: the baby monitor's own sidebar entry is now optional, off
  for a new install, with a title you choose. An existing install keeps its
  entry (config entry version 2).
- Documentation for people installing Casa UI: a new README, installation,
  feature status, release checklist, architecture notes, contributing guide
  and issue templates. `NOTICE.md` and `THIRD_PARTY_NOTICES.md` record the
  licences.
- A Casa UI icon of its own.
- Music library: play an album or playlist from the tapped track ("Redă de
  aici"), and podcasts with their episodes, resume position and played
  marks (`casaui/music/played`).

### Changed

- Keys and names inherited from the original project have Casa UI names. Each
  moves once, by itself: the language and edit draft keys in the browser, the
  dashboard reset marker in Home Assistant's frontend system data, and the
  schema names of the stored layout and archive, which are rewritten with the
  next save. See docs/update-and-rollback.md before rolling back past 1.0.0.
- The consumption page starts with no measuring plugs; add yours in its
  editor.
- Home Assistant 2026.3 or newer is required.

### Fixed

- `services.yaml` was never installed, so the `casaui.activate_mode` action
  had no description in Home Assistant.
- The manifest declares `hassio` as an after dependency, as hassfest
  requires.

### Removed

- Test data and documents tied to a single installation.
- A background image whose licence did not allow redistribution.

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
  UV, sunrise/sunset and the extra readings a weather service publishes as
  sensors, such as frost, air quality or pollen), a 24 h forecast strip, a Lights panel with every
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
- TV on iPhone and iPad: devices without Widevine play the channels that
  have an official clear stream through the TV add-on's HLS proxy and the
  relay; protected channels stay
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
- The weather detail says when the chosen weather service is not answering
  and another one is shown in its place.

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

- Your own library stations are always shown in full; only SomaFM's long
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
  (for example air quality, PM2.5 and PM10, pollen, frost risk, alerts).

### Changed

- Ozone counts as a reading when Casa UI picks the weather entity, so a
  richer weather entity wins over a plainer one.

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

## Earlier releases

Releases up to 0.1.0-beta.14 belong to the original project Casa UI was
started from; see [NOTICE.md](NOTICE.md).
