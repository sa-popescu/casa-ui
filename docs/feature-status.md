# Feature status

Updated: 2026-12-01, for release 1.21.0

What works today, what depends on something else being installed, and what is
partial. Available means the main path is implemented and covered by the
project's tests; it does not promise that every hardware integration behaves
the same way.

## Pages

| Page | Status | What you get |
| --- | --- | --- |
| Home | Available | Generated from Home Assistant areas: a hero with clock and weather, house modes, lights, what is on, one tile grid per room; editing in place (order, pin, wide, hide, rebuild from Home Assistant), versions, shared layout |
| Weather scene | Available | The top of Home is a live picture of the weather now (clouds, rain, storm, snow, fog, stars, drops on the glass), from Home Assistant's condition, precipitation and wind; the moon is tonight's moon in its real phase, lit on the side it is lit in the sky; a line on what the next hours bring, from the hourly forecast; animated, still or off per device, and a choice of background for the wall tablet's screensaver. Needs a weather entity; the forecast line needs an hourly forecast |
| Calendar and lists | Available | A Today card on Home: what is left of today in every calendar Home Assistant has (Local Calendar, Google, CalDAV such as iCloud) and how much is left on the lists; its sheet shows the next 7 days and every list, where items are ticked, added and removed. Calendars are read, not edited. Needs a `calendar.*` or `todo.*` entity; hidden otherwise |
| Rooms | Available | Room and floor browsing with the controls Home Assistant allows; unavailable entities are hidden |
| Devices | Available | Screens: the tablets, phones and laptops running Casa UI, what each shows, Wake, Message (with Seen and a sound), Reload, and each screen's connection over 7 days with the cause of each drop. Appliances: grouped by room, with what each is doing, what needs someone, and a page drawn for its kind |
| Media | Available | One player in large (cover, what plays, controls) and every player of the house beside it, each with its own pause and volume; details and grouping in the player's sheet |
| Radio, music library and podcasts | Optional | Need Music Assistant; stations, favourites, sleep timer, library, queue, podcasts with their episodes and where each was left |
| TV | Optional | Needs a DigiTV add-on on the host; otherwise the page says it is not installed |
| Security | Available | Alarm, locks, cameras and chosen sensors; Home Assistant stays the authority |
| Consumption | Available | Energy from Home Assistant's statistics and measuring plugs; the building account section needs the e-bloc.ro integration |
| Settings | Available | Home, devices, entities, people, house modes, notifications, house health, system, backups, versions |
| Home Assistant settings | Available | For administrators, from Settings and the menu: Home Assistant's integrations (reload, disable, enable, delete), repairs, the bell's notifications, errors and warnings of the log, backups (back up now, download, restore everything or Home Assistant only, delete) and, on Home Assistant OS or Supervised, the add-ons (start, stop, restart, update, uninstall, start on boot, watchdog, automatic updates, configuration, log, their web interface inside Casa UI, and the store to install new ones), the scenes and scripts (run; Home Assistant's editor opens inside Casa UI), helpers, zones, people, the users who sign in (add, rename, administrator or not, only from home, switch off, password, delete) and the general settings, the Energy dashboard's devices followed one by one, the addresses Home Assistant is reached at and its network adapters, the voice assistants (which one answers by default, what the voice may control), the developer tools (states, actions, templates, configuration check, reload and restart), and adding an integration or a device Home Assistant found, step by step, drawn by Casa UI (a step with a field Casa UI does not draw yet, such as a map, opens Home Assistant's own dialog inside Casa UI); every other Home Assistant settings page opens inside Casa UI with the way back. |
| Baby monitor | Optional | Needs the WebRTC Camera integration, a go2rtc stream named `bebe` and `bebe-live-card`; hidden otherwise, and its own sidebar entry is an option |
| Automations | Partial | Every Home Assistant automation in one list, with on/off, Run and when it last ran. A builder for one trigger (a state reached, a measurement above or below a value, a time, sunrise or sunset, by hand), conditions (a state, a measurement above or below a value, a window of the day, days of the week) and any number of actions in order, each after its own wait (on or off, open or close, lock or unlock, a thermostat's temperature, a scene or script); an automation made elsewhere has its name, description, mode and JSON body edited as Home Assistant keeps it, and one kept in a package or another YAML file is first moved into automations.yaml (both files copied first, put back if it does not run). Several triggers, templates and choices (if/else inside the actions) are edited in Home Assistant |

## Devices

| Family | Status | Known limits |
| --- | --- | --- |
| Sensor, light, switch, fan | Verified | Main paths tested with real entities |
| Alarm, lock | Verified with limits | Home Assistant decides; Casa UI is not a certified security system |
| Camera, media player | Available | Advanced features depend on what the entity exposes |
| Climate, cover, vacuum, humidifier, water heater, valve | Available, partly tested on hardware | Not every combination of features has been tried |
| People | Available | Depends on the person and device tracker entities you have |

## Appliances

Administrators shape these without code; everything stays a draft until Save,
which first says what changes in the house.

| Feature | Status | What you get |
| --- | --- | --- |
| Kinds of appliance | Available | How a kind recognises its devices, which entity plays which part, its card and its page blocks, with a preview on a real device; a kind of the household's own from a copy; what counts as an appliance at all. See [appliance-profiles.md](appliance-profiles.md) |
| Edit page | Available | One appliance's own names, pinned controls, hidden or regrouped entities, and the kind it is |
| Actions | Available | Buttons that call a Home Assistant service with fixed values, on a kind or on one appliance (also a script, a scene or a button of the house); who may press them and whether they ask first. Never offered on locks, the alarm or services that change the whole installation |
| Status lines | Available | The line under an appliance's name and the large number on its card, chosen part by part on a kind or on one appliance, with Original to go back |
| Consumables | Available | What an appliance replaces or refills, by date or from its sensor; Replaced (with Undo) for anyone in the house, a due notice in Activity and Needs attention, and a Casa UI consumables sensor for automations |

## Not there yet

- a floor plan view;
- voice control from Casa UI.

Pages that are not ready must say so plainly. Nothing incomplete is shown as if
it worked.
