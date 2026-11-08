import { describe, expect, it } from 'vitest';
import { parseConnectionLog, type ConnectionEvent } from '../../../services/deviceProtocol';
import { causeOfOutage } from './connectionCauses';

const DROP = Date.UTC(2026, 10, 8, 3, 0, 40);

describe('causeOfOutage', () => {
  it('takes the cause of the drop logged just before the sensor turned off', () => {
    const events: ConnectionEvent[] = [
      { kind: 'offline', at: DROP - 40_000, cause: 'network' },
      { kind: 'online', at: DROP + 180_000, recoveredAfter: null },
    ];
    expect(causeOfOutage({ from: DROP, to: DROP + 180_000 }, events)).toEqual({ cause: 'network', recoveredAfter: null });
  });

  it('says nothing for an outage the log has no drop for', () => {
    const events: ConnectionEvent[] = [{ kind: 'offline', at: DROP - 3_600_000, cause: 'restart' }];
    expect(causeOfOutage({ from: DROP, to: null }, events)).toEqual({ cause: null, recoveredAfter: null });
  });

  it('keeps the nearest drop when two are close', () => {
    const events: ConnectionEvent[] = [
      { kind: 'offline', at: DROP - 140_000, cause: 'hidden' },
      { kind: 'offline', at: DROP - 30_000, cause: 'reload' },
    ];
    expect(causeOfOutage({ from: DROP, to: null }, events).cause).toBe('reload');
  });

  it('tells a return by reloading itself, with how long it was away', () => {
    const back = DROP + 9 * 60_000;
    const events: ConnectionEvent[] = [
      { kind: 'offline', at: DROP - 35_000, cause: 'unknown' },
      { kind: 'online', at: back + 2_000, recoveredAfter: 540 },
    ];
    expect(causeOfOutage({ from: DROP, to: back }, events)).toEqual({ cause: 'unknown', recoveredAfter: 540 });
  });
});

describe('parseConnectionLog', () => {
  it('reads the events in milliseconds and drops what it does not know', () => {
    const log = parseConnectionLog({
      device_id: '0123456789abcdef0123456789abcdef',
      events: [
        { at: 1772442000, kind: 'offline', cause: 'network', seconds: null },
        { at: 1772442300.5, kind: 'online', cause: 'recovered', seconds: 300 },
        { at: 1772442400, kind: 'online', cause: null, seconds: null },
        { at: 1772442500, kind: 'offline', cause: 'gremlins', seconds: null },
        { at: 'yesterday', kind: 'offline', cause: 'restart' },
        { at: 1772442600, kind: 'paused' },
      ],
    });
    expect(log).toEqual([
      { kind: 'offline', at: 1772442000_000, cause: 'network' },
      { kind: 'online', at: 1772442300_500, recoveredAfter: 300 },
      { kind: 'online', at: 1772442400_000, recoveredAfter: null },
      { kind: 'offline', at: 1772442500_000, cause: null },
    ]);
    expect(parseConnectionLog({ events: 'none' })).toBeNull();
  });
});
