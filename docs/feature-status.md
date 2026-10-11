# Feature status

Updated: 2026-10-11, after release 1.7.1

What works today, what depends on something else being installed, and what is
partial. Available means the main path is implemented and covered by the
project's tests; it does not promise that every hardware integration behaves
the same way.

## Pages

| Page | Status | What you get |
| --- | --- | --- |
| Home | Available | Generated from Home Assistant areas: a hero with clock and weather, house modes, lights, what is on, one tile grid per room; editing in place (order, pin, wide, hide, rebuild from Home Assistant), versions, shared layout |
| Rooms | Available | Room and floor browsing with the controls Home Assistant allows; unavailable entities are hidden |
| Media | Available | One player in large (cover, what plays, controls) and every player of the house beside it, each with its own pause and volume; details and grouping in the player's sheet |
| Radio, music library and podcasts | Optional | Need Music Assistant; stations, favourites, sleep timer, library, queue, podcasts with their episodes and where each was left |
| TV | Optional | Needs a DigiTV add-on on the host; otherwise the page says it is not installed |
| Security | Available | Alarm, locks, cameras and chosen sensors; Home Assistant stays the authority |
| Consumption | Available | Energy from Home Assistant's statistics and measuring plugs; the building account section needs the e-bloc.ro integration |
| Settings | Available | Home, devices, entities, people, house modes, notifications, house health, system, backups, versions |
| Baby monitor | Optional | Needs the WebRTC Camera integration, a go2rtc stream named `bebe` and `bebe-live-card`; hidden otherwise, and its own sidebar entry is an option |
| Irrigation | Partial | Zones need a valve or switch entity, and the master control only stops running zones |
| Automations | Partial | A simple builder for Home Assistant automations; anything more is edited in Home Assistant |

## Devices

| Family | Status | Known limits |
| --- | --- | --- |
| Sensor, light, switch, fan | Verified | Main paths tested with real entities |
| Alarm, lock | Verified with limits | Home Assistant decides; Casa UI is not a certified security system |
| Camera, media player | Available | Advanced features depend on what the entity exposes |
| Climate, cover, vacuum, humidifier, water heater, valve | Available, partly tested on hardware | Not every combination of features has been tried |
| People | Available | Depends on the person and device tracker entities you have |

## Not there yet

- calendar and lists;
- a floor plan view;
- voice control from Casa UI.

Pages that are not ready must say so plainly. Nothing incomplete is shown as if
it worked.
