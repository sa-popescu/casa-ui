import { beforeEach, describe, expect, it, vi } from 'vitest';
import { at } from '../test/must';
import {
  clearHistoryCache,
  downsampleHistory,
  fetchEntityHistory,
  HISTORY_CACHE_TTL_MS,
  HISTORY_MAX_POINTS,
  HISTORY_MAX_WINDOW_HOURS,
  parseHistoryPoints,
} from './haHistory';

const ENTITY_ID = 'sensor.living_room_temperature';
const NOW = Date.parse('2026-09-09T12:00:00.000Z');

/** The compact websocket form: an object keyed by entity id, `lu` and `s`. */
const websocketPayload = {
  [ENTITY_ID]: [
    { lu: 1788940800, s: '21.4' },
    { lu: 1788944400, s: '21.9' },
    { lu: 1788948000, s: '22.3' },
  ],
};

/** The verbose form some builds and the REST endpoint return. */
const verbosePayload = [
  [
    { last_updated: '2026-09-09T08:00:00.000Z', state: '21.4' },
    { last_updated: '2026-09-09T09:00:00.000Z', state: '21.9' },
  ],
];

beforeEach(() => {
  clearHistoryCache();
});

describe('parseHistoryPoints', () => {
  it('reads the compact websocket shape', () => {
    const points = parseHistoryPoints(websocketPayload, ENTITY_ID);
    expect(points).toHaveLength(3);
    expect(points[0]).toEqual({ timestampMs: 1788940800000, value: 21.4 });
  });

  it('reads the verbose array shape', () => {
    const points = parseHistoryPoints(verbosePayload, ENTITY_ID);
    expect(points).toHaveLength(2);
    expect(at(points, 1).value).toBe(21.9);
  });

  it('drops unknown and unavailable rather than charting them as zero', () => {
    const points = parseHistoryPoints(
      { [ENTITY_ID]: [{ lu: 1, s: 'unavailable' }, { lu: 2, s: 'unknown' }, { lu: 3, s: '5' }] },
      ENTITY_ID,
    );
    expect(points).toEqual([{ timestampMs: 3000, value: 5 }]);
  });

  it('returns nothing for an entity the recorder does not keep', () => {
    expect(parseHistoryPoints({}, ENTITY_ID)).toEqual([]);
    expect(parseHistoryPoints([], ENTITY_ID)).toEqual([]);
    expect(parseHistoryPoints(null, ENTITY_ID)).toEqual([]);
  });

  it('sorts points forward in time whatever order they arrived in', () => {
    const points = parseHistoryPoints(
      { [ENTITY_ID]: [{ lu: 30, s: '3' }, { lu: 10, s: '1' }, { lu: 20, s: '2' }] },
      ENTITY_ID,
    );
    expect(points.map((point) => point.value)).toEqual([1, 2, 3]);
  });
});

describe('downsampleHistory', () => {
  it('caps the series a phone has to draw', () => {
    const dense = Array.from({ length: 5_000 }, (_unused, index) => ({
      timestampMs: index * 1000,
      value: index,
    }));
    const sampled = downsampleHistory(dense);
    expect(sampled).toHaveLength(HISTORY_MAX_POINTS);
    // The window must still span end to end, or the chart lies about its range.
    expect(sampled[0]).toEqual(dense[0]);
    expect(sampled[sampled.length - 1]).toEqual(dense[dense.length - 1]);
  });

  it('leaves a short series untouched', () => {
    const sparse = [{ timestampMs: 1, value: 1 }, { timestampMs: 2, value: 2 }];
    expect(downsampleHistory(sparse)).toEqual(sparse);
  });
});

describe('fetchEntityHistory bounds and cache', () => {
  it('asks for the entity only, with attributes switched off', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });

    const message = at(callApi.mock.calls, 0)[0];
    expect(message).toMatchObject({
      type: 'history/history_during_period',
      entity_ids: [ENTITY_ID],
      minimal_response: true,
      no_attributes: true,
    });
    expect(Date.parse(message.end_time) - Date.parse(message.start_time)).toBe(24 * 3600_000);
  });

  it('refuses to widen the window past the ceiling', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW, windowHours: 100_000 });
    const message = at(callApi.mock.calls, 0)[0];
    expect(Date.parse(message.end_time) - Date.parse(message.start_time)).toBe(
      HISTORY_MAX_WINDOW_HOURS * 3600_000,
    );
  });

  it('serves a repeat expansion from cache instead of asking again', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW + 60_000 });
    expect(callApi).toHaveBeenCalledTimes(1);
  });

  it('asks again once the cache has expired', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW + HISTORY_CACHE_TTL_MS + 1 });
    expect(callApi).toHaveBeenCalledTimes(2);
  });

  it('collapses concurrent asks for the same entity into one request', async () => {
    // Twenty sensor tiles expanded at once must not be twenty round trips.
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW })),
    );
    expect(callApi).toHaveBeenCalledTimes(1);
    expect(results.every((result) => result.status === 'ready')).toBe(true);
  });

  it('keeps separate entities separate', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, 'sensor.other', { nowMs: NOW });
    expect(callApi).toHaveBeenCalledTimes(2);
  });

  it('caches an empty answer, because an excluded entity stays empty', async () => {
    const callApi = vi.fn().mockResolvedValue({});
    const first = await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW + 1_000 });
    expect(first.status).toBe('empty');
    expect(callApi).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failure, so the next expansion retries', async () => {
    const callApi = vi.fn().mockResolvedValue(null);
    const first = await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW + 1_000 });
    expect(first.status).toBe('unavailable');
    expect(callApi).toHaveBeenCalledTimes(2);
  });

  it('treats a thrown transport error as unavailable, not as a crash', async () => {
    const callApi = vi.fn().mockRejectedValue(new Error('bridge refused'));
    await expect(fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW })).resolves.toMatchObject({
      status: 'unavailable',
      points: [],
    });
  });

  it('bypasses the cache when the user asks for a reload', async () => {
    const callApi = vi.fn().mockResolvedValue(websocketPayload);
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW });
    await fetchEntityHistory(callApi, ENTITY_ID, { nowMs: NOW, force: true });
    expect(callApi).toHaveBeenCalledTimes(2);
  });
});
