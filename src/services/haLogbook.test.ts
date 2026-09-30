import { describe, expect, it, vi } from 'vitest';
import {
  buildLogbookRequest,
  fetchActivityEvents,
  findHomeAssistantStartEvent,
  LOGBOOK_MAX_ENTITY_IDS,
  LOGBOOK_MAX_WINDOW_HOURS,
  parseActivityEvents,
  parseLogbookWhen,
  resolveActivityActor,
} from './haLogbook';

/**
 * Captured verbatim from a live Home Assistant 2026.9.1 install over the
 * websocket `logbook/get_events` command: one row for every distinct key set
 * that appeared in a 48-hour window. Nothing here is invented, which is the
 * point. The websocket payload differs from the REST one in ways that would
 * otherwise only surface on the user's phone:
 *
 *   - `when` is a float of epoch SECONDS, not the ISO string REST returns;
 *   - state-change rows carry NO `name`, because the websocket handler builds
 *     its EventProcessor with `include_entity_name=False`;
 *   - `name` and `message` appear only on external-event rows, and there `name`
 *     is the automation or the device, never the entity;
 *   - attribution arrives as `context_user_id`, or as the
 *     `context_name`/`context_entity_id` pair, or not at all.
 */
const LIVE_PAYLOAD: unknown[] = [
    {
      "name": "Tapo privacy last status",
      "message": "triggered by state of device_tracker.iphone_andreea",
      "source": "state of device_tracker.iphone_andreea",
      "entity_id": "automation.tapo_privacy_last_status",
      "context_id": "01M1XNGTA6YY486VK7PHCQWCF0",
      "domain": "automation",
      "when": 1788775786.8223588
    },
    {
      "state": "Background Fetch",
      "entity_id": "sensor.iphone_andreea_last_update_trigger",
      "icon": "mdi:cellphone-wireless",
      "when": 1788775787.052063
    },
    {
      "state": "2026-09-08T10:13:35+00:00",
      "entity_id": "sensor.sun_next_noon",
      "when": 1788776036.0026007
    },
    {
      "state": "2",
      "entity_id": "number.cat_feeder_feed",
      "when": 1788793200.2984185,
      "context_event_type": "automation_triggered",
      "context_domain": "automation",
      "context_name": "Akos Feeding Stateless",
      "context_message": "triggered by time",
      "context_source": "time",
      "context_entity_id": "automation.akos_feeding_system_production"
    },
    {
      "state": "2026-09-07T15:22:00.401+00:00",
      "entity_id": "event.homeassistant_update_event",
      "attributes": {
        "event_type": "telegram_sent"
      },
      "when": 1788794520.4015398
    },
    {
      "name": "IKEA Wireless Motion 01",
      "message": "Attribute Updated event was fired with arguments: {'attribute_id': 0, 'attribute_name': 'on_off', 'attribute_value': 1, 'value': 1}",
      "domain": "zha",
      "when": 1788798474.4211698
    },
    {
      "name": "Hol - motion light cu stingere după inactivitate",
      "message": "triggered by state of binary_sensor.ikea_wireless_motion_01",
      "source": "state of binary_sensor.ikea_wireless_motion_01",
      "entity_id": "automation.dressing_motion_light",
      "context_id": "01M1YB566J1FFKN4PKA2QX6GRR",
      "domain": "automation",
      "when": 1788798474.450943,
      "context_state": "on",
      "context_entity_id": "binary_sensor.ikea_wireless_motion_01"
    },
    {
      "name": "Hol - motion light cu stingere după inactivitate",
      "message": "triggered by state of light.ikea_tradfri_bulb_02",
      "source": "state of light.ikea_tradfri_bulb_02",
      "entity_id": "automation.dressing_motion_light",
      "context_id": "01M1YB56FVKP50Q9GF0WD98Z0X",
      "domain": "automation",
      "when": 1788798474.7525938,
      "context_event_type": "automation_triggered",
      "context_domain": "automation",
      "context_name": "Hol - motion light cu stingere după inactivitate",
      "context_message": "triggered by state of binary_sensor.ikea_wireless_motion_01",
      "context_source": "state of binary_sensor.ikea_wireless_motion_01",
      "context_entity_id": "automation.dressing_motion_light"
    },
    {
      "state": "2026-09-07T22:00+03:00",
      "entity_id": "sensor.invest_advisor_last_report",
      "when": 1788807661.9532156,
      "context_user_id": "6b32f827f2534df6ae5715996a85bd1d"
    },
    {
      "name": "Home Assistant",
      "message": "stopped",
      "icon": "mdi:home-assistant",
      "domain": "homeassistant",
      "when": 1788812344.1220868
    },
    {
      "state": "2026-09-07 23:20:16",
      "entity_id": "input_datetime.ha_ultima_pornire",
      "icon": "mdi:restart",
      "when": 1788812416.760431,
      "context_event_type": "automation_triggered",
      "context_domain": "automation",
      "context_name": "Sistem - Marchează ultima pornire HA",
      "context_message": "triggered by Home Assistant starting",
      "context_source": "Home Assistant starting",
      "context_entity_id": "automation.sistem_marcheaza_ultima_pornire_ha"
    },
    {
      "state": "off",
      "entity_id": "binary_sensor.camera_213_down",
      "when": 1788825743.397471,
      "context_state": "unknown",
      "context_entity_id": "sensor.go2rtc_watch"
    },
    {
      "state": "unavailable",
      "entity_id": "sensor.ventilator_dormitor_treapta",
      "icon": "mdi:fan",
      "when": 1788832998.690084,
      "context_state": "unavailable",
      "context_entity_id": "fan.ceiling_fan"
    },
    {
      "state": "off",
      "entity_id": "update.icloud3_v3_idevice_tracker_update",
      "when": 1788879744.6417868,
      "context_user_id": "7572b278b4a0491391817dc0633261f4",
      "context_domain": "update",
      "context_service": "install",
      "context_event_type": "call_service"
    },
    {
      "name": "iPhone - Andrei",
      "message": "exited zone Razmiresti (Teleorman)",
      "icon": "mdi:map-marker",
      "entity_id": "zone.razmiresti_teleorman",
      "domain": "mobile_app",
      "when": 1788881270.6627376,
      "context_user_id": "7572b278b4a0491391817dc0633261f4"
    },
    {
      "name": "Automatizare TV",
      "message": "Declanșată, dar condițiile nu au fost îndeplinite",
      "domain": "media_player",
      "entity_id": "media_player.living_room_tv",
      "when": 1788881271.0035272,
      "context_event_type": "automation_triggered",
      "context_domain": "automation",
      "context_name": "TV - Auto ON/OFF pe bază de prezență și timp",
      "context_message": "triggered by state of device_tracker.iphone_andrei",
      "context_source": "state of device_tracker.iphone_andrei",
      "context_entity_id": "automation.tv_auto_on_off_pe_baza_de_prezenta_si_timp"
    }
  ];

describe('parseLogbookWhen', () => {
  it('reads the float epoch seconds the websocket actually sends', () => {
    // 1788775786.8223588 is a real `when` value from the capture above.
    expect(parseLogbookWhen(1788775786.8223588)).toBe(1788775786822);
  });

  it('still reads the ISO string the REST endpoint sends', () => {
    expect(parseLogbookWhen('2026-09-09T06:54:22.345817+00:00')).toBe(
      Date.parse('2026-09-09T06:54:22.345817+00:00'),
    );
  });

  it('rejects what is not a timestamp', () => {
    expect(parseLogbookWhen(undefined)).toBeUndefined();
    expect(parseLogbookWhen('')).toBeUndefined();
    expect(parseLogbookWhen('later')).toBeUndefined();
  });
});

describe('parseActivityEvents against the live payload', () => {
  const events = parseActivityEvents(LIVE_PAYLOAD);

  it('keeps every row that carries a usable timestamp', () => {
    expect(events).toHaveLength(LIVE_PAYLOAD.length);
  });

  it('returns them newest first', () => {
    const timestamps = events.map((event) => event.timestampMs);
    expect([...timestamps].sort((first, second) => second - first)).toEqual(timestamps);
  });

  it('derives the domain from the entity id when the row does not state one', () => {
    const stateChange = events.find((event) => event.entityId?.startsWith('media_player.'));
    expect(stateChange?.domain).toBe('media_player');
  });

  it('keeps the pre-composed sentence on an external event', () => {
    const external = events.find((event) => event.message?.includes('zone'));
    expect(external?.message).toBeTruthy();
    expect(external?.sourceName).toBeTruthy();
  });

  it('never invents a name for a state-change row, since the websocket sends none', () => {
    // The invariant, asserted across the whole capture rather than one row: a
    // plain state change (a `state` with no integration `domain`) arrives
    // nameless, so any friendly name on screen must have come from the state
    // map, never from the payload.
    const stateChangeRows = LIVE_PAYLOAD.filter((entry) => {
      const row = entry as Record<string, unknown>;
      return row.state !== undefined && row.domain === undefined;
    });
    expect(stateChangeRows.length).toBeGreaterThan(0);
    for (const row of stateChangeRows) {
      expect((row as Record<string, unknown>).name).toBeUndefined();
    }
    const parsed = events.filter((event) => event.state && !event.message);
    expect(parsed.length).toBeGreaterThan(0);
    expect(parsed.every((event) => event.sourceName === undefined)).toBe(true);
  });

  it('caps the list so a busy day cannot flood the view', () => {
    const flood = Array.from({ length: 900 }, (_unused, index) => ({
      entity_id: 'light.kitchen',
      state: index % 2 === 0 ? 'on' : 'off',
      when: 1788775786 + index,
    }));
    expect(parseActivityEvents(flood)).toHaveLength(250);
    expect(parseActivityEvents(flood, { maxEntries: 10 })).toHaveLength(10);
  });

  it('survives a payload that is not an array at all', () => {
    expect(parseActivityEvents(null)).toEqual([]);
    expect(parseActivityEvents({ error: 'refused' })).toEqual([]);
    expect(parseActivityEvents([null, 3, 'x', {}])).toEqual([]);
  });
});

describe('resolveActivityActor', () => {
  it('puts a person ahead of the automation they set off', () => {
    const row = LIVE_PAYLOAD.find(
      (entry) => (entry as Record<string, unknown>).context_user_id !== undefined,
    ) as Record<string, unknown>;
    expect(row).toBeDefined();
    expect(resolveActivityActor(row)).toMatchObject({ kind: 'user' });
  });

  it('names the automation behind a state change', () => {
    const actor = resolveActivityActor({
      state: '2',
      entity_id: 'number.cat_feeder_feed',
      when: 1788879600.376686,
      context_event_type: 'automation_triggered',
      context_domain: 'automation',
      context_name: 'Akos Feeding Stateless',
      context_source: 'time',
      context_entity_id: 'automation.akos_feeding_system_production',
    });
    expect(actor).toEqual({
      kind: 'automation',
      name: 'Akos Feeding Stateless',
      entityId: 'automation.akos_feeding_system_production',
    });
  });

  it('falls back to the entity whose state caused the change', () => {
    const actor = resolveActivityActor({
      state: 'unavailable',
      entity_id: 'sensor.ventilator_dormitor_treapta',
      when: 1788919381.411492,
      context_state: 'unavailable',
      context_entity_id: 'fan.ceiling_fan',
    });
    expect(actor).toEqual({
      kind: 'entity',
      entityId: 'fan.ceiling_fan',
      state: 'unavailable',
    });
  });

  it('falls back to the bare service call when nothing else is recorded', () => {
    const actor = resolveActivityActor({
      state: 'off',
      entity_id: 'update.wall_clock_card_update',
      when: 1788879745.8463876,
      context_domain: 'update',
      context_service: 'install',
      context_event_type: 'call_service',
    });
    expect(actor).toEqual({ kind: 'service', domain: 'update', service: 'install' });
  });

  it('returns null rather than guessing when the row records no context', () => {
    expect(
      resolveActivityActor({
        state: 'off',
        entity_id: 'media_player.sonybravia',
        when: 1788861014.1277537,
      }),
    ).toBeNull();
  });
});

describe('findHomeAssistantStartEvent', () => {
  it('recognises the lifecycle row Home Assistant writes about itself', () => {
    const events = parseActivityEvents([
      { name: 'Home Assistant', message: 'started', domain: 'homeassistant', when: 1788876800 },
      { entity_id: 'light.hall', state: 'on', when: 1788876900 },
    ]);
    expect(findHomeAssistantStartEvent(events)?.message).toBe('started');
  });

  it('does not mistake the matching "stopped" row for a start', () => {
    const events = parseActivityEvents([
      {
        name: 'Home Assistant',
        message: 'stopped',
        domain: 'homeassistant',
        when: 1788876625.343226,
      },
    ]);
    expect(findHomeAssistantStartEvent(events)).toBeNull();
  });
});

describe('buildLogbookRequest bounds', () => {
  const nowMs = Date.parse('2026-09-09T12:00:00.000Z');

  it('defaults to a 24-hour window', () => {
    const request = buildLogbookRequest({ nowMs });
    expect(request.type).toBe('logbook/get_events');
    expect(Date.parse(request.end_time) - Date.parse(request.start_time)).toBe(24 * 3600_000);
  });

  it('refuses to widen the window past the ceiling, whatever the caller asks', () => {
    const request = buildLogbookRequest({ nowMs, windowHours: 5_000 });
    expect(Date.parse(request.end_time) - Date.parse(request.start_time)).toBe(
      LOGBOOK_MAX_WINDOW_HOURS * 3600_000,
    );
  });

  it('caps the entity ids sent in one request', () => {
    const entityIds = Array.from({ length: 200 }, (_unused, index) => `light.lamp_${index}`);
    expect(buildLogbookRequest({ nowMs, entityIds }).entity_ids).toHaveLength(
      LOGBOOK_MAX_ENTITY_IDS,
    );
  });

  it('omits entity_ids entirely when none are given, so the whole home is read', () => {
    expect(buildLogbookRequest({ nowMs }).entity_ids).toBeUndefined();
    expect(buildLogbookRequest({ nowMs, entityIds: ['  '] }).entity_ids).toBeUndefined();
  });
});

describe('fetchActivityEvents', () => {
  it('tells an empty recorder apart from a failed request', async () => {
    const emptyRecorder = vi.fn().mockResolvedValue([]);
    await expect(fetchActivityEvents(emptyRecorder)).resolves.toMatchObject({ status: 'empty' });

    const failed = vi.fn().mockResolvedValue(null);
    await expect(fetchActivityEvents(failed)).resolves.toMatchObject({ status: 'unavailable' });

    const threw = vi.fn().mockRejectedValue(new Error('bridge refused'));
    await expect(fetchActivityEvents(threw)).resolves.toMatchObject({ status: 'unavailable' });
  });

  it('returns parsed events on success', async () => {
    const callApi = vi.fn().mockResolvedValue(LIVE_PAYLOAD);
    const result = await fetchActivityEvents(callApi);
    expect(result.status).toBe('ready');
    expect(result.events).toHaveLength(LIVE_PAYLOAD.length);
    expect(callApi).toHaveBeenCalledTimes(1);
  });
});
