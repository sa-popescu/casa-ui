# Casa UI

A compact, touch friendly dashboard for Home Assistant, in English, Romanian,
Italian and French.

Casa UI runs as a panel inside Home Assistant. It builds a Home page from your
areas, shows each device as a tile you can switch with one tap, and opens the
details in a side sheet on a computer or a bottom sheet on a phone. The layout
is shared: everyone in the house sees the same dashboard on desktop, tablet and
phone, and it is kept in Home Assistant rather than in the browser.

<!--
  Screenshots: take them from a demo house (the Home Assistant "demo"
  integration, or tests/fixtures/sample-home.json in the dev harness), never
  from a real home. Put them in docs/images/ and link them here with absolute
  raw.githubusercontent.com URLs, so HACS can render them too.
-->
Screenshots will follow. They are taken from a demo house, so what you see is
what a fresh install looks like.

## What you get

- Home, generated from your Home Assistant areas, with simple editing: reorder,
  pin, make a tile wide, hide it, or rebuild it from Home Assistant
- Rooms, Media, Security, Consumption and Settings pages, each built from the
  entities you actually have
- details for every kind of device (lights, climate, covers, locks, alarm,
  cameras, media players, vacuums, sensors, helpers and more)
- a Today card on Home with the house's calendars and lists: the week's
  events, and lists ticked, added to and cleared from the tablet
- one Activity inbox for what needs attention and what happened
- house modes (Home, Away, Night, Vacation, or your own), with a
  `select.casaui_mod_casa` entity and a `casaui.activate_mode` action
- actionable notifications run by the integration, so they work with the app
  closed
- house health: batteries, devices and integrations that stopped answering,
  updates and the Zigbee network
- energy from Home Assistant's statistics, and a wall tablet mode
- light and dark themes, phone, tablet and desktop layouts

## Requirements

- Home Assistant 2026.3 or newer
- an administrator account for the first setup
- HACS, if you want to install and update through it

## Install

### With HACS

Casa UI is not in the HACS default list yet, so add it as a custom repository:

1. In Home Assistant, open HACS, then the menu in the top right corner, then
   Custom repositories.
2. Add `https://github.com/sa-popescu/casa-ui` with the type Integration.
3. Search for Casa UI in HACS, open it and select Download.
4. Restart Home Assistant.
5. Go to Settings, Devices and services, Add integration, and pick Casa UI.

Casa UI appears in the sidebar. HACS tells you when a new release is out.

### By hand

1. Download `casaui.zip` from the latest
   [release](https://github.com/sa-popescu/casa-ui/releases).
2. Unpack it into the `custom_components/casaui` folder of your Home
   Assistant configuration, so that `manifest.json` sits directly in it.
3. Restart Home Assistant and add the integration as above.

The repository itself does not contain the built app, so copying the
`custom_components` folder from a checkout is not enough. To build and install
from source, see [Installing from source](docs/deploy-from-source.md).

More detail, updating and removing are in [Installation](docs/installation.md).

## First run

Open Casa UI from the sidebar. On a new install it reads your areas, devices
and entities and builds a first Home, which an administrator publishes as the
shared layout. From then on every device of the house loads that layout.

A few things make the result better:

- put your devices in areas in Home Assistant; Casa UI groups by area, and
  Settings has an assistant that suggests an area for devices that have none
- floors named like `Cottage - Ground floor` are grouped into a second
  property, for homes with more than one place
- hide what you never want to see, from the tile or from Home Assistant; hidden
  entities stay off Home and Media

## Casa UI as an app of its own

Casa UI also runs without Home Assistant's interface around it, at
`https://<your Home Assistant address>/casaui_app/`. It signs in on its own
screen with a Home Assistant account (the one-time code too, when the
account has one), and Home Assistant's pages never show. Install it from the
browser's menu ("Install app", or "Add to Home Screen" on an iPhone) to get
Casa UI's icon and a window of its own; it starts even when the network is
not there yet.

It can also have an address of its own, so nobody ever sees Home Assistant:
point a hostname at Home Assistant (with the Cloudflared app, add it under
"Additional hosts" with the service `http://homeassistant:8123`), then write
it in the Casa UI integration's options under "Casa UI's own addresses". Any
page opened on that address opens Casa UI; the first time, after Home
Assistant's next start.

## Who can do what

Casa UI uses the Home Assistant account you are signed in with. It never asks
for a token and never stores one.

- every signed in user can open Casa UI and control what Home Assistant lets
  them control
- only owners and administrators can change the shared layout, the house modes,
  the notification rules and other house wide settings; members can change
  their own preferences on their own device
- Home Assistant stays the final authority: commands go through it, with its
  permissions, and lock or alarm codes stay with Home Assistant; house modes
  never unlock anything

Casa UI is not a certified alarm or safety system. Treat its security page as a
convenient view on top of Home Assistant, not as a replacement for one.

## Privacy

- everything Casa UI keeps lives in your Home Assistant: the shared layout and
  settings in `.storage/casaui_*`, preferences in your account, and a few
  per device choices in the browser
- Casa UI sends nothing to its authors. There is no telemetry and no account
- when the app breaks, it reports the error to your own Home Assistant log
  (Settings, Advanced, Casa UI log), with addresses, tokens and entity values
  removed first
- the optional features below talk to the services you set up for them, such
  as Music Assistant or a radio directory for station logos

The details are in [Security and privacy](docs/security-and-privacy.md).

## Optional integrations

Casa UI works with a plain Home Assistant. Some pages light up only when
something else is installed, and stay out of the way otherwise.

- **Radio and the music library** needs the Music Assistant integration.
  Without it, the Radio page and library say Music Assistant is missing.
- **TV page** needs a DigiTV add-on on the Home Assistant host (slug ending in
  `digitv_m3u`). Without it, the page says the add-on is not installed.
- **Baby monitor** needs the WebRTC Camera integration, a go2rtc stream named
  `bebe` and the `bebe-live-card` card in `/config/www`. Without it, the
  monitor is hidden; its own sidebar entry is an option of the integration,
  off by default.
- **Building account on Consumption** needs an e-bloc.ro account, added in
  Casa UI under Settings > Accounts and services > e-bloc.ro (or in Home
  Assistant under Settings > Devices & services > Casa UI > Add e-bloc.ro
  account). Without it, the section is not shown.
- **Energy on Consumption** needs Home Assistant's energy statistics or plugs
  that measure power. Without it, only what exists is shown.
- **Zigbee recovery on System and House health** needs a binary sensor for the
  Zigbee coordinator and a date helper for its last reset, named with those
  words. Without it, the rows are not shown.
- **Wall tablet dimming** needs Fully Kiosk Browser. Without it, the
  screensaver still works, without brightness control.
- **Calendar and lists on Home** needs any `calendar.*` or `todo.*` entity:
  Local Calendar, Google Calendar, CalDAV (iCloud), Shopping list, Local
  To-do. Without it, the Today card is not shown.
- **Weather extras** needs sensors named after your weather entity, such as
  `sensor.<weather>_pollen`. Without it, the hero shows the weather entity
  alone.

### An iPhone calendar (iCloud)

Home Assistant reads iCloud calendars through its CalDAV integration, and
Casa UI shows every calendar it has:

1. At [account.apple.com](https://account.apple.com), Sign-In and Security,
   App-Specific Passwords, create a password for Home Assistant.
2. In Home Assistant, Settings, Devices and services, Add integration,
   CalDAV: URL `https://caldav.icloud.com`, your Apple Account e-mail as the
   username and the app-specific password.

Each iCloud calendar becomes a `calendar.*` entity, and its events show in
the Today card within ten minutes of being added on the phone. If your
iCloud Reminders do not appear as lists (the newer Reminders are not served
over CalDAV), use a Home Assistant list such as Local To-do or Shopping
list, which Casa UI ticks and adds to.

The baby monitor's sidebar entry is set in Settings, Devices and services,
Casa UI, Configure.

## Languages

English, Romanian, Italian and French ship complete. Casa UI follows the
language of your Home Assistant profile, and you can pick another one in its
Settings.

## Troubleshooting

- Casa UI is missing from the list of integrations: restart Home Assistant
  after installing, and check that `manifest.json` sits directly in the
  `custom_components/casaui` folder of your configuration.
- The panel stays black: the release zip was not unpacked completely; reinstall
  it from HACS or unpack `casaui.zip` again, then reload the page.
- You still see the previous version after an update: close and reopen the
  Home Assistant app, or reload the browser tab.
- Editing is not offered: your account is not an owner or administrator.

More cases are in [Installation](docs/installation.md#troubleshooting).

## Reporting a problem

Open an [issue](https://github.com/sa-popescu/casa-ui/issues) with the Casa UI
and Home Assistant versions, the browser or app you use, and the steps that lead
to the problem. Settings, Support and feedback has a diagnostics file you can
attach: it holds versions and counts only, no names, addresses or values.

Never post tokens, addresses or screenshots of your home in an issue. Security
problems go through a private report, as described in [SECURITY.md](SECURITY.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), and the [documentation index](docs/README.md)
for how the parts fit together.

## Licence

Casa UI is free software under the GNU General Public License, version 3. See
[LICENSE](LICENSE), [NOTICE.md](NOTICE.md) for where it comes from, and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the components it bundles.
