# Dashboard theme system

## Public model

The visual system has independent axes:

- `appearanceMode`: `auto | light | dark`;
- resolved appearance: `light | dark`;
- background: `neutral | home-hub | ocean-mist | sunset-amber | forest-glass`;
- accent: adaptive application accent, never inferred from the background;
- status and device colors: semantic, local to their domain.

`neutral` is the default background. It resolves to the grouped Apple-style off-white canvas in Light appearance and to the black base canvas in Dark appearance.

The background is kept in `ha.dashboard.background`. An unknown value there is shown as `neutral`, among them the `total-white` and `total-black` of releases before 1.0, which are never rendered or offered by the UI (`src/theme/dashboardTheme.ts`). The older `ha.dashboard.wallpaper` key is no longer read since 1.10.

## Semantic color layers

Components must consume `--ui-*` tokens rather than selecting a color based on appearance:

- canvas and containers: `--ui-bg-canvas`, `--ui-bg-grouped`, `--ui-bg-elevated`, `--ui-panel-bg`, `--ui-page-bg`;
- surfaces: `--ui-surface-primary`, `--ui-surface-secondary`, `--ui-surface-tertiary`, `--ui-surface-glass*`;
- text: `--ui-text-primary`, `--ui-text-secondary`, `--ui-text-tertiary`, `--ui-text-disabled`;
- structure: `--ui-border`, `--ui-border-strong`, `--ui-separator`, `--ui-fill-*`;
- interaction: `--ui-accent`, `--ui-accent-strong`, `--ui-focus-ring`;
- status: `--ui-success`, `--ui-warning`, `--ui-danger`, `--ui-info`;
- depth: `--ui-scrim`, `--ui-shadow`, `--ui-shadow-soft`.

The former `--profile-sheet-*` namespace has been removed. Components, onboarding and portaled UI all consume the same `--ui-*` contract.

## Component rules

1. Structural text never uses `text-white`, `text-black` or a raw gray.
2. Structural surfaces never use `bg-white/*` or `bg-black/*`.
3. Content surfaces such as camera video, photographs and color pickers may use intrinsic colors.
4. Device and status colors must pair color with an icon or text label.
5. Portaled UI must inherit the theme from the root document.
6. Small text must keep at least WCAG AA contrast in both appearances.
7. Shared components must support increased contrast and reduced transparency.

## Compact redesign (September 2026)

The dashboard now draws solid surfaces on a warm neutral canvas. Colour is kept
for state (the `--ui-tone-*` sets on tiles and chips) and for the accent, never
for decoration.

- type: Geist, bundled under `src/assets/fonts/geist`; 22 px page titles
  (`--ui-type-page`), 15 px names, 13 px meta;
- radii: 8 px controls (`--ui-radius-control`), 12 px tiles and cards
  (`--ui-radius-tile`), 20 px sheets and dialogs (`--ui-radius-sheet`);
- spacing on an 8 px grid (`--ui-space-*`), page gutters 16 / 24 / 28 px;
- one tile (`src/components/compact/Tile.tsx`), 68 px high and 64 px on
  phones, where the icon well toggles and the body opens the detail;
- details open on demand in `DetailSheet`: a bottom sheet below 768 px, a
  drawer on the right above.

The shell (`src/compact/shell`) has one navigation per width: a labelled
sidebar from 1024 px, an icon rail from 768 px and a tab bar with "More" below.

## One material

The Liquid Glass material, its `backdrop-filter` blur and the compact skin
that used to flatten it are gone (end of September 2026). The pages that are not built
from the compact components draw with a few classes in `src/assets/index.css`,
all solid fills from the tokens with 12 px corners:

- `ui-panel`: a layer above the page, such as a dialog, a menu, a banner or a
  bottom bar;
- `ui-control`: a bordered control on a surface, such as a field, a chip or a
  round icon control;
- `ui-selected`: the selected option, tab or row;
- `ui-button`, with `ui-button-primary`, `ui-button-danger` and
  `ui-button-ghost`;
- `ui-icon-button`, `ui-input`, `ui-switch` (GlassToggle), `segmented-control`
  (GlassSegmentSelect), and `dashboard-content-surface` with its `-soft` group.

`GlassModal` always draws the plain `--ui-scrim` behind a `ui-panel`; it no
longer takes a backdrop class. The `--ui-surface-glass*` tokens remain as
aliases of the solid surfaces, so older markup that names them stays opaque.
Only the onboarding palette keeps a few see-through fills, and those turn
solid under Reduced Transparency.

## Weather scene and outlined tiles (November 2026)

Home's hero and the wall tablet's screensaver can lie on a live picture of
the weather (`src/compact/weatherScene/`), chosen with Andrei on mockups:

- `sceneModel.ts` gathers Home Assistant's conditions into seven scenes
  (clear, partly, cloudy, rain, storm, snow, fog), by day and by night, with
  an intensity (pouring, or the hour's precipitation) and wind;
  `sceneDefs.ts` holds what each scene draws as data (sky colours, clouds,
  rain, snow, fog, lightning, drops on the glass), so a scene is tuned there;
- it is drawn on a canvas, at most 30 frames a second, nothing while hidden
  or covered, one still picture with reduced motion, fewer drops on a slow
  device. It is content, like a photograph: the overlays on it (the shade on
  the text's side, the see-through pills) may be translucent;
- text over a scene takes its ink (`sceneInk`): white with a soft shadow, or
  dark on the two bright day skies (snow and fog). `sceneDefs.test.ts` holds
  4.5:1 against the sky behind the text and 3:1, for large text, against the
  brightest cloud;
- the scene's accent marks only what sits on it (the forecast line, the
  chances of rain); `--ui-accent` stays the app's.

A tile that is on is outlined by default (Settings › Appearance › Tiles that
are on): the tile keeps `--ui-tone-off-bg`, and its tone draws only the line,
a soft light, the icon and the status (`[data-tile-style="outline"]` in
`compact.css`, set on `.cx-app`). On a light page the icon takes the tone's
text colour. "Filled" keeps the tones as they were. Open covers have their own
tone, `--ui-tone-cover-*` (teal).

The scene, the drops on the glass and the tile style are chosen per device
(`services/lookPreferences.ts`), like the appearance; the screensaver's
background (photo, weather or plain) is a wall tablet setting.

## Migration order

1. Shared Glass components.
2. App shell, navigation, Builder and modal shells.
3. Top-level pages.
4. Context panels.
5. Cards, preserving intentional device-state palettes.
6. Remove the temporary class-substring Light Mode overrides.

Current migration status:

- shared Glass primitives and the app shell are migrated;
- Builder/RightSidebar, its catalog and the shared context-panel shell use
  semantic fields, content surfaces and shared segmented/toggle controls;
- structural surfaces for Rooms, Security, Settings and Consumptions use the
  shared semantic content material;
- Sensor, Light and Switch context panels now use semantic structural colors,
  shared content surfaces and the common context header/secondary-page shells;
- Climate, Alarm and Lock panels now use the same structural contract while
  keeping HVAC, protection and lock-state colors local to their status visuals;
- camera/video surfaces and utility/device palettes intentionally retain their
  intrinsic colors;
- Camera, Media, Vacuum, Cover and Weather panels are migrated. Intrinsic camera
  video and vacuum map surfaces deliberately keep a dark contrast layer for
  controls drawn over unpredictable imagery.
- the context-panel phase is complete, including the Consumption editor and
  guided setup surfaces;
- card internals and their Builder skeletons use the semantic contract. White
  overlays remain only over unpredictable visual content such as camera video,
  media artwork, color gradients and explicit device-state palettes;
- support cards (Greeting, Members, Scenes) and context micro widgets use the
  same tokens. The temporary dashboard Light Mode class-substring corrections
  have been removed, so each component is now responsible for its own contrast.

## Release matrix

Validate every route at `xs`, `sm`, `md`, `xl` and `2xl` using:

- Light + Neutral;
- Dark + Neutral;
- Light and Dark with every artistic background;
- increased contrast;
- reduced transparency;
- keyboard focus, disabled, warning, error and selected states.
