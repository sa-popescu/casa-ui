# Product plan

What Casa UI should become, grounded in the installation it actually runs on
rather than in the home the upstream project imagined.

## The installation

Measured from the Home Assistant registries on 2026-09-09.

| | |
| --- | --- |
| Devices | 175, of which **36 have an area** |
| Entities | 1433, of which **3 have an area** |
| Areas | 12, across **two properties** |
| Floors | 5 |

**Two homes in one instance.** An apartment on the ninth floor at Sălaj 261
(Acasă, Bucătărie, Debara, Dormitor, Hol intrare, Sufragerie) and a house at
Răzmirești with a cellar, a ground floor and an upper floor (Beci, Bucătărie,
Camera tehnică, Sufragerie, Dormitor Alex, Dormitor Andreea). The house has no
devices assigned yet.

**What the home is made of**, by weight:

- **Media, the largest controllable category.** 14 media players: two Bravia
  televisions, Apple TV, Chromecast, MiTV, AirPlay targets, Music Assistant,
  Spotify, DLNA, radio.
- **Lighting.** 13 lights, of which 5 are IKEA TRADFRI E27 bulbs, driven over
  Zigbee through ZHA, with 3 VALLHORN motion sensors and a wireless switch.
- **Cameras.** 7, through Tapo and go2rtc.
- **Climate and air.** 2 Gree units, 1 humidifier, 1 fan, a Vesync purifier,
  an LG refrigerator.
- **Presence.** 3 persons, 4 device trackers, iBeacon, two iPhones.
- **Weather.** Met.no, OpenWeatherMap twice, WeatherKit, Netatmo.
- **Infrastructure.** AdGuard, TP-Link routers, Speedtest, ping, system
  monitor, Watchman, MQTT, Raspberry Pi power supply.

**What the home does not have**, and never will in this form: solar panels, a
home battery, an electric vehicle, a pool, irrigation, a gas meter, or a smart
water meter. Everything the upstream project built its consumption story
around is absent.

**What it does have instead**, and what the consumption story should be built
on:

- `sensor.index_contor` and `sensor.plati_si_chitante` from the e-bloc
  integration: the building's meter index and the maintenance charges, which
  is how utilities actually reach a Romanian apartment.
- Three plugs that measure real power, current and voltage: the ozone
  purifier, the cat litter box, and the air filter. Per-appliance, not
  whole-house.

**Maintenance is an underserved surface.** 116 update entities and 14
`problem` binary sensors, plus Watchman, AdGuard, Speedtest and ping. Abundant
real signal, currently scattered.

**Bespoke automations exist and are invisible.** Hallway and dressing-room
light lockouts, built from input booleans and timers. When a light is held off
deliberately, the dashboard shows only that it is off.

## The work

Ordered so that each step unblocks the next.

### 1. Area assignment assistant

**Built.** The premise was wrong in scale and the correction matters: of the
139 devices without an area, only 19 are placeable hardware. The rest are
Home Assistant's own `entry_type: "service"` rows — HACS frontend plugins,
add-ons, Sun, AdGuard, Spotify — plus devices whose only entities carry an
`entity_category`, which is what actually separates a plugin exposing a config
switch from a plug exposing a real one.

So this is a one-minute review of 19 rows, not a hundred-device migration.
Seven get a confident suggestion from their names; the other twelve are left
blank, because guessing is worse than an empty field. Every write is explicit
and one device at a time, through `config/device_registry/update`.

Known blind spot: a battery-powered Zigbee controller whose only entities are
a battery level and an identify button classifies as unplaceable. Nothing is
lost today, but the next paired button will not appear in the list.

### 2. Property above floor

The floor selector lists `Etaj 9` next to `Răzmirești - Parter` as if they were
in the same building. Introduce a property level above floors, derived from the
floor set, so switching home switches the whole dashboard context. Remember the
last property per device.

### 3. Consumption rebuilt on what exists

Discard the solar, grid, battery and EV flow entirely. Build instead:

- the building charges and meter index from e-bloc, with their history;
- per-appliance power from the three measuring plugs, ranked by draw;
- a monthly view that matches how the bill actually arrives.

### 4. Media as its own surface

Fourteen players and no place to see them. What is playing, where, and moving
it between rooms. This replaces the consumption tab in the bottom bar for a
home shaped like this one.

### 5. Adaptive navigation

Tabs derived from what the home has, not a fixed five. A home with no alarm and
no cameras should not spend a tab on security; a home with 14 players should
spend one on media.

### 6. Density and honest empty states

A group holding one device should render inline in its header rather than as a
full card. Sensors collapse into a compact strip. A tile with no value says why
it has none: not configured, unavailable, or waiting.

### 7. Time

Nothing in the interface knows how long anything has been true. The panel
bridge already permits `history/history_during_period` and
`logbook/get_events`. A "what changed" surface would answer the question people
actually open the app with.

### 8. Command feedback

Pending, confirmed, failed, with a visible timeout. The optimistic path that
faked success while offline has been removed; this is what replaces it.

### 9. Surface the lockouts

When an automation is deliberately holding a light off, say so on the card
rather than showing an ordinary off state.

## Principles

- **A number is shown only when it was measured.** Everything else says why it
  is missing. This has already been applied to the consumption page and the
  device cards, and it is not negotiable anywhere else.
- **Nothing is labelled beta or preview.** A feature is finished or it is not
  present.
- **The interface adapts to the home.** It does not ask the home to look like
  the one the product imagined.
