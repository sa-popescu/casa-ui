# Installation

Casa UI is a Home Assistant integration that serves its own app and registers
a sidebar panel. You install it once, add it from Settings, and open it from
the sidebar. You do not need to edit `configuration.yaml`, create a token, or
copy files to `/config/www`.

## Requirements

- Home Assistant 2026.3 or newer (the brand icon needs 2026.3; Casa UI is
  tested on the latest 2026.9 release)
- an owner or administrator account, to add the integration and publish the
  first layout
- HACS, for installing and updating through it

## Install with HACS

Until Casa UI is in the HACS default list, add it as a custom repository:

1. Open HACS, then the menu in the top right corner, then Custom repositories.
2. Add `https://github.com/sa-popescu/casa-ui`, type Integration.
3. Find Casa UI in HACS and select Download. HACS installs the latest release.
4. Restart Home Assistant.
5. Go to Settings, Devices and services, Add integration, and pick Casa UI.

## Install by hand

1. Download `casaui.zip` from the [releases](https://github.com/sa-popescu/casa-ui/releases)
   page, and `SHA256SUMS` if you want to check the download.
2. Unpack the zip into `/config/custom_components/casaui/`. The folder must end
   up holding `manifest.json`, the Python files and a `frontend/` folder.
3. Restart Home Assistant, then add the integration as in step 5 above.

Copying `custom_components/casaui` from a checkout of the repository is not
enough, because the built app is not committed. To build it yourself and
install over SSH, see [Installing from source](deploy-from-source.md).

## First launch

1. Open Casa UI from the sidebar.
2. On a new install it reads your areas, devices and entities through the Home
   Assistant session you are signed in with, and builds a first Home.
3. Signed in as an owner or administrator, that Home is published as the
   shared layout. Other users see it from then on.
4. Tidy it up from Home: reorder, pin, widen or hide tiles. Settings has the
   rest, including an assistant for devices that have no area yet.

## Options

Settings, Devices and services, Casa UI, Configure has the optional sidebar
entries. Today that is the baby monitor's own entry at `/bebe`, with its title.
It is off on a new install. See the optional integrations in the
[README](../README.md#optional-integrations) for what the baby monitor needs.

## Updating

With HACS, install the new release when HACS offers it and restart Home
Assistant if HACS asks. By hand, replace the folder with the new zip's content
and restart.

Then reload open Casa UI pages, or close and reopen the Home Assistant app. The
panel loads `index.html?v=<version>-<hash of the installed files>`, so a normal
reload is enough. If a page still behaves like the old version, it is usually
an open tab that started before the update.

[Updates and rollback](update-and-rollback.md) has the checklist and how to go
back to an earlier release.

## Removing

1. Settings, Devices and services, Casa UI, Delete. The sidebar entries go away.
2. Remove Casa UI in HACS, or delete `/config/custom_components/casaui/`.
3. Restart Home Assistant.

The shared layout and settings stay in `.storage/casaui_*` so a reinstall finds
them. Delete those files too if you want them gone.

## Troubleshooting

### Casa UI does not appear in the integrations list

- Restart Home Assistant after installing.
- Check that `/config/custom_components/casaui/manifest.json` exists. If the zip
  was unpacked into a subfolder, move its content up one level.
- Check the Home Assistant log for `casaui` errors.

### The panel is black or does not load

- Check that `/config/custom_components/casaui/frontend/index.html` exists. If
  it does not, the install is incomplete: reinstall from HACS or unpack the
  release zip again.
- Reload the page, and look in the browser console for failed requests under
  `/casaui_static/`.

### Editing is not offered

- Your account has to be an owner or administrator in Home Assistant.
- Open Casa UI through the sidebar rather than a direct link to its files: the
  app talks to Home Assistant through the panel, on the same address.

### The sidebar entry survives an uninstall

Home Assistant occasionally keeps a panel registered after a failed unload.
Restart Home Assistant; Casa UI removes its panels when it unloads.

### Something else

Settings, Advanced, Casa UI log lists the errors the app reported to Home
Assistant. Include them, with the versions and the steps, when you open an
issue.
