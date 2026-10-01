# P4 - Command reliability checklist

Last updated: 2026-07-22.

This checklist verifies that the dashboard does not show as successful a command that Home Assistant has not confirmed.

## Connection

- [x] During `offline`, `reconnecting` and `reauth_required` no command is sent. Verified by physically unplugging Ethernet on 2026-07-22.
- [x] If the connection drops during a command, the optimistic preview is removed. Verified on real HA on 2026-07-22.
- [x] After reconnecting the UI restarts from the HA state, not from the last local value. Verified on real HA on 2026-07-22.

## Light and Climate

- [x] Dragging brightness quickly: only the last value stays visible and is confirmed. Verified on card and panel on real HA on 2026-07-22.
- [x] Changing color or color temperature quickly: an earlier confirmation does not overwrite the latest choice. RGB color verified on real HA on 2026-07-22.
- [ ] Change Climate temperature, range, humidity, fan, preset and swing.
  - [x] Target temperature verified from card and panel on real HA on 2026-07-22; the setpoint aliases of the integration under test are supported as well.
  - [ ] Temperature range and target humidity, if supported. Postponed: the Climate test entity is not working.
  - [ ] HVAC mode, fan, preset and swing, if supported. Postponed: the Climate test entity is not working.
- [ ] Service refusal or timeout restore the HA value without leaving a false success; the Climate setpoint timeout stays silent so as not to generate intrusive notifications.

## Cover, Alarm and Lock

- [ ] Send `Open`, then immediately `Close`: the more recent command replaces the previous one.
- [ ] Verify position and slats with a cover that exposes the real attributes.
- Cover tests postponed: no real entity available in the test installation.
- [ ] Alarm and Lock change state only after the final HA confirmation.
- [ ] A connection loss does not leave `arming`, `unlocking` or `opening` states stuck.

## Media Player

- [x] Play/Pause, Stop and Power wait for the new HA state. Verified on real HA on 2026-07-22.
- [x] Volume, mute, shuffle, repeat, source, sound mode and seek wait for the related attribute. Supported functions verified on real HA on 2026-07-22.
- [x] Previous/next track and playlist clearing end on the positive response of the service. Supported functions verified on real HA on 2026-07-22.
- [x] Join/Unjoin verify `group_members` when available. Verified when exposed by the device on 2026-07-22.
- [x] The waiting border appears only during `sending` or `awaiting_confirmation`. Verified on 2026-07-22.

## Switch

- [x] Turning on and off from card, panel and Home Assistant stay synchronized. Verified on real HA on 2026-07-22.
- [x] In Edit Mode the controls do not send commands. Covered by the automated contract and verified during dashboard testing.

## Vacuum and secondary controls

- [ ] Start, Pause, Stop, Return, spot/area cleaning and power wait for the HA state or attribute.
- [ ] `Locate` and proprietary commands end on the positive response of the service.
- Vacuum tests postponed: no real entity available in the test installation.
- [ ] PTZ and light flash do not invent a state: they use the response of the service.
- [ ] The related Select/Number/Toggle controls wait for the new HA value.
- [ ] Lock unlocking from a generic micro control stays blocked and defers to the protected card.

## Required outcome

The P4 core is tested on real HA for Light, Switch, Media Player and intentional connection loss. Advanced Climate, Cover and Vacuum remain in the postponed hardware matrix and will have to be verified once compatible real entities are available.
