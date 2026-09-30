import type { MockEntityState, MockEntityStateMap } from '../../types/ha';

// Someone who lives here, as Home Assistant's person entity describes them.
export type HomePerson = {
  entityId: string;
  name: string;
  picture?: string;
  // The person's state: home, not_home, a zone's name, unknown.
  state: string;
  isHome: boolean;
  // When the state last changed.
  since?: number;
  trackers: string[];
};

export type PersonTracker = {
  entityId: string;
  name: string;
  state: string;
  lastSeen?: number;
  battery?: number;
};

// What the person's detail shows: where they are, since when, when a tracker
// last reported, and the battery of the one that placed them.
export type PersonDetail = {
  person: HomePerson;
  lastSeen?: number;
  battery?: number;
  // The tracker Home Assistant used for the current state.
  source?: PersonTracker;
  trackers: PersonTracker[];
};

function readTime(value: unknown): number | undefined {
  const time = typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(time) ? time : undefined;
}

function readNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : undefined;
}

function friendlyName(entityId: string, entity: MockEntityState | undefined, prefix: string) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId.slice(prefix.length);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

// Everyone Home Assistant knows as a person, those at home first. A person
// with no tracker and no state is the account Home Assistant adds for a
// login, not someone who lives here: the Home chip's count and the sheet both
// read this list, so they always agree on who is left out.
export function listPeople(states: MockEntityStateMap): HomePerson[] {
  const people: HomePerson[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (!entityId.startsWith('person.')) continue;
    const attributes = entity.rawAttributes ?? {};
    const trackers = stringList(attributes.device_trackers);
    const state = String(entity.state ?? '');
    if (trackers.length === 0 && (state === 'unknown' || state === 'unavailable' || state === '')) continue;
    people.push({
      entityId,
      name: friendlyName(entityId, entity, 'person.'),
      picture: typeof attributes.entity_picture === 'string' ? attributes.entity_picture : undefined,
      state,
      isHome: state === 'home',
      since: readTime(attributes.__last_changed),
      trackers,
    });
  }
  return people.sort((first, second) => Number(second.isHome) - Number(first.isHome) || first.name.localeCompare(second.name));
}

export function countPeople(people: HomePerson[]): { home: number; total: number } | null {
  return people.length > 0 ? { home: people.filter((person) => person.isHome).length, total: people.length } : null;
}

// A phone's battery: the companion app puts it on the tracker itself, or in a
// sensor named after the tracker ("device_tracker.pixel" and
// "sensor.pixel_battery_level").
function trackerBattery(entityId: string, entity: MockEntityState | undefined, states: MockEntityStateMap): number | undefined {
  const own = readNumber(entity?.rawAttributes?.battery_level) ?? readNumber(entity?.rawAttributes?.battery);
  if (own !== undefined) return own;
  const objectId = entityId.slice(entityId.indexOf('.') + 1);
  for (const candidate of [`sensor.${objectId}_battery_level`, `sensor.${objectId}_battery`]) {
    const value = readNumber(states[candidate]?.state);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function describePerson(person: HomePerson, states: MockEntityStateMap): PersonDetail {
  const own = states[person.entityId];
  const trackers: PersonTracker[] = person.trackers.map((entityId) => {
    const entity = states[entityId];
    return {
      entityId,
      name: friendlyName(entityId, entity, 'device_tracker.'),
      state: String(entity?.state ?? 'unknown'),
      lastSeen: readTime(entity?.rawAttributes?.__last_updated),
      battery: trackerBattery(entityId, entity, states),
    };
  });
  const sourceId = own?.rawAttributes?.source;
  const source = trackers.find((tracker) => tracker.entityId === sourceId);
  const seen = trackers.map((tracker) => tracker.lastSeen).filter((time): time is number => time !== undefined);
  return {
    person,
    lastSeen: seen.length > 0 ? Math.max(...seen) : readTime(own?.rawAttributes?.__last_updated),
    battery: source?.battery ?? trackers.find((tracker) => tracker.battery !== undefined)?.battery,
    source,
    trackers,
  };
}
