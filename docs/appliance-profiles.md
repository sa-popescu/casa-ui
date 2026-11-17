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

The integrations skipped, the excluded domains, whether the generic profile
takes anything, and its two domain lists are the household's `rules`
(`ApplianceRules`, Casa UI's in `DEFAULT_APPLIANCE_RULES`). Kinds of
appliance edits them all (`profileEditor/RulesSection.tsx`): the plain page
and the integrations in view, the three domain lists under "Advanced", each
with its explanation and the devices of the house it decides now. A change
stays a draft, with the appliances a save would bring in and take out
(`profileEditor/rulesModel.ts`), until Save; each changed list has its own
"Original", and leaving with a draft asks first. Only the rules that differ
from Casa UI's are stored, so the others follow its later versions.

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

- `status`: the line under its name on the card and on top of its page,
  either the name of one of Casa UI's lines (`status/builtInLines.ts`) or a
  line of the household's own, both made of parts read from its slots (the
  AC's mode and room temperature, a plug's watts; see Status lines below);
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

`equipment.appliances` in the shared app configuration, version 5
(`profiles/applianceSettings.ts`):

```json
{
  "version": 5,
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
match, slots, a status line and blocks, or it is left out. Version 1 had
only `hidden`, at the same place, and version 2 had no actions, so both
read as they are. Version 3 came with the actions: a Casa UI from before
them keeps only the fields it knows when it writes the document back, so it
would drop them; it takes a version 3 document as newer and leaves it
alone (shown, never written). Version 4 came with the household's own status
lines (a profile's `status` as a line, a device's `status`), and version 5
with the consumables (a profile's and a device's `consumables`, a device's
`hiddenConsumables`), for the same reason. Everything is checked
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

## Patterns

A name pattern (`name` in a selector, `text` in a condition) lives in the
shared configuration and runs on every screen, where a backtracking
expression could hang the very page that would fix it. So only a subset is
compiled (`isSafePattern` in `compileProfile.ts`): literals, classes, groups,
alternatives, anchors and at most eight optional parts ("?"), with no
repetition ("*", "+", "{n}"), no look-around and no back-references, 160
characters at most. Anything else matches nothing. Matching ignores case and
accents (both sides go through `stripMarks`), so "Hrănitor" and "hranitor"
are the same, and so are the two encodings of "ș".

## The editor

Dispozitive › Aparate › "Tipuri de aparate" (also a row under Settings ›
Administration), for those who may change the household's configuration. The
code is in `src/compact/equipment/profileEditor/`:

- `ProfilesListPage`: every kind with what it is (from Casa UI, changed, the
  household's own, switched off) and how many devices it has now; a copy of
  any kind starts a new one; the rules for devices no kind recognises;
- `ProfileEditorPage`: one page, seven sections (name and icon, recognition,
  parts, card with its status line, page, actions, consumables). `editorModel.ts` holds the logic without React and is
  tested by itself;
- recognition has a fixed shape, so there is no and/or to choose: every
  requirement must hold, any one condition meets a requirement, and hints and
  exclusions sit under "More". Values are picked from what the house has;
  names are typed as words (compiled to escaped literals), and a pattern that
  says more than words is shown as it is and checked;
- the match list (`MatchList`, `useDraftHouse`) is redone on every change:
  which devices the draft recognises and through which condition, which kind
  each device ends up with, what the others lack, and, in the save bar, which
  devices a save would move to another kind;
- nothing reaches the house until Save. A built-in profile stores only the
  fields that differ from the shipped one (`storedOf`), so the rest keeps
  following later versions; each section has its own "Original", and the
  whole profile can go back or be switched off. A part taken away (no card
  action) is stored as null. The block list is stored whole once changed, so
  it does not pick up a block a later version adds until it is reset;
- saving is compare-and-set on the shared document: a change is a function
  of the settings as they are now (`useApplianceSettings.save`), so edits of
  different things merge, and an edit of the same profile by someone else
  asks: keep editing, save mine, or drop mine. A document written by a newer
  Casa UI is shown and never written back;
- lists are reordered with up and down buttons, never by dragging, and every
  repeated control is at least 44 px; the page works at 320 px wide;
- a card's action is a service of its entity's own domain, on the entity of
  a slot (never an entity id from the data), and is never offered on a lock,
  an alarm or a cover (`quickActionOf`);
- on an appliance's page an administrator can say which kind the device is
  ("Tipul aparatului"), which wins over recognition.

The choices follow a survey of comparable products and editors; the main
ones: explain every match, no boolean operators to
choose, explicit save, sparse overrides with a reset beside what changed,
no free regular expressions.

## One appliance's page

"Edit page" on an appliance (administrators) changes how Casa UI shows that
one device, over its profile: a name for a control or a reading, entities
left off the page, a few pinned on top in a chosen order, an entity moved to
another group (controls, settings, diagnostics). It is kept per device id
under `devices` in the shared document, next to the kind the device was said
to be (`profiles/deviceEdits.ts`), and nothing in Home Assistant changes.

The profile's parts are found on the entities as Home Assistant has them,
and the household's changes are laid over what was found. So a rename or a
move never changes what an appliance is; an entity left off the page drops
out of a part that takes several (the readings) but a part that is one
entity (the main control) keeps it.

## New appliances

`known` in the shared document lists the devices the household has seen. An
appliance on a device outside it is announced in the Activity inbox to those
who may change the configuration ("New appliance: X, recognised as Y"), and
opening it, hiding it or ignoring the notice settles it. The first such
session writes every device there is as known, so nothing already in the
house is announced. The watch needs the profile engine, so the shell loads
it apart (`appliances/NewApplianceWatcher.tsx`) and reads its notices from a
small store (`components/homeAttention/newApplianceNotices.ts`).

## Editing safely

- Undo and Redo in the profile editor walk the draft's steps
  (`useDraftHistory.ts`); changes made in quick succession are one step;
- the household's changes to a built-in profile carry `basedOn`, a short
  name of the built-in version they were made over. When a later Casa UI
  ships another version, the editor says so, names the parts that stay the
  household's and offers to keep them (which notes the new version). The
  parts left alone follow the new version by themselves.

## Actions

An action is a button on an appliance's page that calls one Home Assistant
service with fixed data. The code is in `src/compact/equipment/actions/`:
`actionModel.ts` (no React) decides what may be called, reads what a
service takes and builds the call; `ActionsPanel.tsx` is the block on the
page; `ActionEditor.tsx` and `ServiceFields.tsx` are the form, the same on a
kind and on one device.

- on a kind (`actions` of a profile, the section "Actions" of the editor) an
  action calls a part of the appliance, a slot, on its first entity. It
  never names an entity, so the kind carries to another house;
- on one device ("Edit page", `devices[id].actions`) an action calls one of
  the device's entities, or a script, a scene or a button of the house (the
  service is then the one each takes: `turn_on`, `turn_on`, `press`). The
  device may also leave a kind's action off (`hiddenActions`);
- never called: a lock, the alarm, the camera, `update`, `homeassistant`,
  `hassio`, `backup`, `recorder`, `logger`, `system_log`, `shell_command`,
  `python_script` and `pyscript`, nor what `security/dashboardAccess.tsx`
  already keeps from people without the right (restart, updates, backups).
  The panel bridge lets any well formed service name through, so this is
  the one place that says what an action may call; Home Assistant's own
  permissions stay the authority over who may call what;
- the data holds plain values only, never a target (`entity_id`,
  `device_id`, `area_id`, `target`, `variables`...). The form reads the
  service's fields from `get_services`, sections opened up, and offers a
  number with its limits, yes or no, a choice from a list or text. There is
  no free JSON: a field of another kind (a time, a colour) is marked as one
  Casa UI cannot fill in, and a service that needs one is called through a
  script. A number entity's limits and a select's options come from the
  target itself, since Home Assistant describes those fields as free text;
  a script's data is checked against the script's own fields and sent as
  its `variables`;
- "Everyone" (the default) or "Administrators only" (Home Assistant
  administrators; the others do not see it), and whether it asks before it
  is sent. A cover always asks: it may be a garage door;
- the page draws the "actions" block under its other blocks unless the
  profile puts it elsewhere. Each action is checked when drawn and again
  when pressed, against the services and states of that moment: a target
  gone or unavailable, a service gone or values Home Assistant no longer
  takes leave the button off with the reason under it. While Home Assistant
  has not listed its services the buttons wait;
- the editors show the very call ("What is sent") on a real device and
  whether Home Assistant would take it. Only what would not read back stops
  a save: an action without a label or a service, or (on a kind) one whose
  part is gone. A service gone or values Home Assistant no longer takes may
  pass (an integration down for a while), so they are said in the action's
  row and do not stop the save of anything else;
- the built-in profiles ship no actions. The name of a built-in profile's
  version (`basedOn`) leaves out `actions` while it has none, so the
  household's changes made before actions existed are not taken as made
  over another version.

## Status lines

The line under an appliance's name is data (`status/statusLineModel.ts`):
parts joined with " · ", and an optional large number. A part reads one
entity, on a kind a part of the appliance (a slot) and on one device also
one of that device's own entities, its state or the first of up to three
attributes that has a value, and says it as:

- `text`: as the household reads it (an option's name made readable), or
  `raw` exactly as the integration gives it;
- `onOff`: words for on and for off (Casa UI's On and Off when none); off,
  unknown, unavailable and empty all count as off;
- `number`: with its unit and a rounding step (1, 0.5, 0.1, 0.01, or
  `auto`: tenths under 10, whole from there), as it comes when none;
- `time`: a time of day.

It may have words around it, "{}" where the value goes (before the value
when there is none), and words for when it is off; and it may show only
while its own entity or another part is on. A part with nothing to say is
left out: its slot holds nothing, its value is missing, empty, unknown,
unavailable or not a number, or it waits for something that is off. It is
substitution only: the value goes into the words as text, never as a
pattern, and React draws the result as text. The attention line (an open
door, an appliance Home Assistant cannot reach) still takes its place.

Casa UI's nine lines (climate, humidifier, fan, TV, fridge, feeder, litter
box, plug, plain) are written in this shape in `status/builtInLines.ts`,
with catalogue keys as words so they keep their plural and their four
languages; the code that drew them before was compared with them on the test
house in many states before it was removed, and the few states in which they
differ on purpose are in that commit. A built-in profile's version is taken
over the line's name, so a change to one of these lines needs a new name
(`statusLineModel.test.ts` pins them). A stored line keeps a catalogue key
only when one of these lines uses it.

On a kind the line is edited in the card section of the profile editor:
"Start from" one of Casa UI's lines, then each part (where it reads, what of
it with the entity's present value, how, the words, when), up and down, at
most six, the large number, and the cards of the kind's devices drawn with
the draft. Changing a part makes the line the household's; the section's
Original brings Casa UI's back. A line of the household's that reads or
waits for a part the kind no longer has stops the save. On one device,
"Edit page" offers the kind's line or one of its own, started as a copy of
the kind's; an entity gone from the device only leaves its part silent.

## Consumables

What an appliance replaces or refills: a filter, the water, the sand
(`consumables/consumableModel.ts`). A consumable has an id, a name and an
icon, and says it needs replacing one of two ways:

- by time: `every` so many days, weeks or months from the last
  replacement (months by the calendar, the 31st becoming the last day of a
  shorter month), "soon" `soonDays` before (a week when left out, never
  more than half the interval). Until someone marks it replaced it is "not
  known" and never warns;
- from a sensor (`sensor`, a part on a kind, one of its own entities on one
  device): a flag, on when it needs replacing, or with `below` a number that
  needs replacing at or below it (a percentage drawn as a bar).

A kind's consumables reach every appliance of the kind; "Edit page" can
leave one off one appliance and add consumables of that appliance alone.
One reading a sensor the device does not have is left out.

When each was replaced is not in the shared document, which only an
administrator writes, since anyone who replaced a filter must be able to
say so. The integration keeps it (`custom_components/casaui/consumables.py`,
`.storage/casaui_consumables`), by device id and consumable id:

- `casaui/consumables/replaced` `{device_id, consumable_id, at?, undo?}`,
  for anyone signed in who may control the house (an administrator or a
  member, never a read-only user): replaced now by the server's clock, at
  `at` (not in the future, at most two years back), or with `undo` back to
  the date before. The device must be in Home Assistant's device registry;
  at most 12 consumables per device and 300 devices. Nothing else can be
  changed through it;
- `casaui/consumables/forget` `{device_id, consumable_id}`, administrators
  only: the editors send it after a save that removed a consumable.
  Consumable ids are made from the time they were created and never
  reused, so a date left behind is read by nobody;
- the sensor "Casa UI consumables" holds them all in its `replaced`
  attribute (left out of the recorder), so every screen sees a change at
  once; its state is the last replacement. The app finds it as Casa UI's
  sensor with that attribute, not by its id.

On screen: a "Consumables" block, under the other blocks unless the
profile places it, with where each stands, a bar, who replaced it and when,
"Replaced" for anyone (with Undo in the toast) and "Replaced on another
day…"; once one is due, the card's and the page's warning (after the
appliance's own problems, so it counts in "Needs attention"); and a notice
in Activity, category "Consumables due", for everyone. The notice's id
carries the date it was due, so after a replacement the next time is news
again. The watcher behind it (`consumables/ConsumableWatcher.tsx`) works
out which appliances have consumables only when the settings or the
registries change, and reads where each stands on every state.

The built-in profiles ship no consumables; like `actions`, `consumables`
is left out of a built-in profile's version name while it has none.

## Next

Languages added at run time.
