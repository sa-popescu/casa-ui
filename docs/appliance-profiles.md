# Appliance profiles

Dispozitive › Aparate lists the appliances of the house (the AC, the TV, the
litter box, a plug…) and gives each a page. Which device is which kind, which
of its entities plays which part and how its card and page look is not code
per kind: it is a profile, written as data, read by a small engine in
`src/compact/equipment/profiles/`. The built-in profiles are in
`profiles/builtIn/`; the household's own profiles and changes live in the
shared app configuration and use the same shape, so a new kind of appliance
needs no code unless it needs a block nobody has drawn yet.

## How a device gets its profile

`discoverAppliances` (`appliances/applianceModel.ts`) goes through Home
Assistant's device registry:

- a service entry, a disabled device, a device without live entities, or one
  whose entities all come from a skipped integration (the screens, music
  players, phones) is not an appliance;
- a device with nothing visible, or with a visible entity of an excluded
  domain (a camera), is not one either;
- every profile with a `match` scores the device (`recognizeDevice.ts`): it
  must meet every `require` group (one condition of each), must meet no
  `exclude`, and then scores `base` plus the weight of each signal it meets.
  The highest score wins; even scores go to the lower `order`;
- when no profile scores, the generic profile (`other`) takes the device if
  one of its visible controls (not a setting or a diagnostic) is of an
  appliance domain (switch, number, select, button, valve…) and none is of a
  domain whose devices live elsewhere (lights, blinds, locks, speakers). So a
  thermometer or a door sensor never shows, and a new relay or pump does;
- the household can also say which profile a device is, whatever it looks
  like.

A condition is one of `{ entity: selector, includeHidden? }` (the device has
such an entity), `{ text: pattern }` (its name, the name given to it, its
model or its maker) or `{ platform: [...] }` (its integration). Weights carry
the evidence: what a device has counts more than what it is called, because
a smart plug is often named after what it feeds ("Litiera", "Frigider").

## Slots

A slot names a part of the appliance: `primary` (the main entity, which the
power button and the card follow), `clean`, `remote`, `readings`… Each has
`find` (selectors tried in order, the first that finds anything wins), `pick`
(`one` or `all`) and `visible` (`prefer` a visible entity, `only` visible
ones, or `any`). A selector matches when every field it gives holds: domain,
device class (from the registry, else the state), category (`none`,
`config`, `diagnostic`) and `name`, a case-insensitive pattern tested on the
integration's own name for the entity and on its id without the domain.
Integrations name things in English whatever the language of the house, so
those names are the steady part.

## What a profile draws

- `status`: one of the presets in `appliances/statusPresets.ts`, which put
  the appliance in one line from its slots (the AC's mode and room
  temperature, a plug's watts);
- `active`: when the card counts as running (an entity of a slot in `is`, or
  in none of `isNot`);
- `attention`: sensors that need someone when on, besides the problem,
  safety, leak, smoke and gas ones every appliance has;
- `quick`: the one action a card offers, a service of the slot entity's own
  domain (`press`, `set_value` with `{ value: 1 }`); the entity always comes
  from the slot, never from the data;
- `blocks`: the page, top to bottom. `profileCatalogue.ts` lists the blocks and
  which slots each one draws ("claims"); `appliances/applianceBlocks.tsx` maps
  them to components. Every entity no block claimed is listed under the
  blocks (controls, then settings, then diagnostics), so nothing is out of
  reach. `layout: 'wide'` gives blocks drawn in two columns of their own (the
  TV, the litter box) the page's width.

A truly new kind of drawing (a washing machine's programme dial, say) needs a
block written once; after that any profile can use it.

## The shared document

`equipment.appliances` in the shared app configuration, version 2
(`profiles/applianceSettings.ts`):

```json
{
  "version": 2,
  "hidden": ["<device id>"],
  "profiles": {
    "fridge": { "icon": "thermometer" },
    "fan": { "disabled": true },
    "pool_pump": {
      "name": { "text": { "ro": "Pompă piscină", "en": "Pool pump" } },
      "icon": "waves",
      "match": { "require": [[{ "text": "pump|pomp" }]], "base": 50 },
      "slots": { "primary": { "find": [{ "domain": ["switch"], "category": ["none"] }] } },
      "status": "generic",
      "active": { "slot": "primary", "isNot": ["off"] },
      "blocks": []
    }
  },
  "devices": { "<device id>": { "profile": "plug" } },
  "rules": { "genericDevices": true }
}
```

A built-in id takes only the parts given; a new id needs a name, an icon, a
match, slots, a status preset and blocks, or it is left out. Version 1 had
only `hidden`, at the same place, so it reads as is. Everything is checked
when read (`profileValidation.ts`): a part that does not check out is
dropped, and a built-in profile keeps its own; names are the household's
words (catalogue keys are for the built-in profiles); patterns must compile
and stay under 160 characters. Everyone reads the document; only a Home
Assistant administrator writes it.

## Tests

- `appliances/appliancePages.characterization.test.tsx` draws the list and
  every page of a test house (`applianceHouse.fixture.ts`, modelled on the
  real one) and compares them with snapshots. A change meant to be visible
  updates them on purpose (`npx vitest run <file> -u`), in its own commit,
  with the diff read before it is accepted;
- `profiles/profileEngine.test.ts` checks the catalogue against what draws
  it, that every built-in profile reads back through the same checks as the
  household's, and the household's changes over the built-in ones;
- `profiles/recognizeDevice.test.ts` and `profileValidation.test.ts` cover
  what counts as an appliance and what the checks refuse.

## Next

The profile editor in Settings (duplicate, change, reset a profile, with the
devices it matches shown live), "Edit page" per device with a notice in
Activity when a new appliance shows, then custom actions (any Home Assistant
service with fixed data checked against its schema), status line templates
and consumables.
