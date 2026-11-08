import type { ConnectionEvent, ConnectionOfflineCause } from '../../../services/deviceProtocol';
import type { Outage } from './connectionHistory';

/*
 * The outages come from Home Assistant's recorder (the screen's "connected"
 * sensor); why each one happened comes from the integration's connection log
 * (casaui/device/log). The two are matched by time.
 *
 * The log dates a drop from when the screen was last heard from; the sensor
 * turns off when Home Assistant notices, 30 to 45 seconds later. A return is
 * logged and recorded at the same moment.
 */

// How far before the sensor's drop the log's may lie, and after it.
const DROP_BEFORE_MS = 150_000;
const DROP_AFTER_MS = 60_000;
// How far from the sensor's return the log's may lie, either way.
const RETURN_WITHIN_MS = 120_000;

export type OutageCause = {
  // Why it dropped; null where the log has nothing for this outage.
  cause: ConnectionOfflineCause | null;
  // It came back by reloading itself after this many seconds; null otherwise.
  recoveredAfter: number | null;
};

/** What the connection log says about one outage. */
export function causeOfOutage(outage: Outage, events: readonly ConnectionEvent[]): OutageCause {
  let cause: ConnectionOfflineCause | null = null;
  let nearest = Number.POSITIVE_INFINITY;
  for (const event of events) {
    if (event.kind !== 'offline') continue;
    const offset = event.at - outage.from;
    if (offset < -DROP_BEFORE_MS || offset > DROP_AFTER_MS) continue;
    if (Math.abs(offset) < nearest) {
      nearest = Math.abs(offset);
      cause = event.cause;
    }
  }
  let recoveredAfter: number | null = null;
  if (outage.to !== null) {
    const back = events.find(
      (event) => event.kind === 'online' && event.recoveredAfter !== null && Math.abs(event.at - (outage.to as number)) <= RETURN_WITHIN_MS,
    );
    if (back && back.kind === 'online') recoveredAfter = back.recoveredAfter;
  }
  return { cause, recoveredAfter };
}
