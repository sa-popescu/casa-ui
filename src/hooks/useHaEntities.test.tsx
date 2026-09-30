// @vitest-environment jsdom

import { act, cleanup, render } from '@testing-library/react';
import { memo, useCallback } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { HaDataProvider } from '../context/HaDataContext';
import { createHaEntityStore, type HaEntityStore } from '../services/haEntityStore';
import { createHaRegistryService } from '../services/haRegistryService';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';
import { entityMapEquality, useEntities, useEntity, useEntityStates, useHaStates } from './useHaEntities';

function entity(state: string): MockEntityState {
  return { state, rawAttributes: {} };
}

// Counts the renders of each probe by name.
function createRenderLog() {
  const counts = new Map<string, number>();
  return {
    hit: (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1),
    count: (name: string) => counts.get(name) ?? 0,
  };
}

type Log = ReturnType<typeof createRenderLog>;

const LampProbe = memo(function LampProbe({ log }: { log: Log }) {
  log.hit('lamp');
  const lamp = useEntity('light.lamp');
  return <span data-testid="lamp">{lamp?.state ?? 'none'}</span>;
});

const PlugProbe = memo(function PlugProbe({ log }: { log: Log }) {
  log.hit('plug');
  const plug = useEntity('switch.plug');
  return <span data-testid="plug">{plug?.state ?? 'none'}</span>;
});

const PairProbe = memo(function PairProbe({ log }: { log: Log }) {
  log.hit('pair');
  const pair = useEntities(['light.lamp', 'switch.plug']);
  return <span>{Object.keys(pair).length}</span>;
});

// Counts the lights that are on: a selection that changes rarely.
const LightsOnProbe = memo(function LightsOnProbe({ log }: { log: Log }) {
  log.hit('lightsOn');
  const selector = useCallback(
    (states: MockEntityStateMap) =>
      Object.entries(states).filter(([id, value]) => id.startsWith('light.') && value.state === 'on').length,
    [],
  );
  const count = useEntityStates(selector);
  return <span data-testid="lights-on">{count}</span>;
});

const SwitchesProbe = memo(function SwitchesProbe({ log }: { log: Log }) {
  log.hit('switches');
  const selector = useCallback((states: MockEntityStateMap) => {
    const selected: MockEntityStateMap = {};
    for (const [id, value] of Object.entries(states)) if (id.startsWith('switch.')) selected[id] = value;
    return selected;
  }, []);
  useEntityStates(selector, entityMapEquality);
  return null;
});

const PageProbe = memo(function PageProbe({ log }: { log: Log }) {
  log.hit('page');
  useHaStates();
  return null;
});

function Shell({ store, log }: { store: HaEntityStore; log: Log }) {
  log.hit('shell');
  return (
    <HaDataProvider store={store} registries={registries}>
      <LampProbe log={log} />
      <PlugProbe log={log} />
      <PairProbe log={log} />
      <LightsOnProbe log={log} />
      <SwitchesProbe log={log} />
      <PageProbe log={log} />
    </HaDataProvider>
  );
}

const registries = createHaRegistryService();

afterEach(cleanup);

describe('HA store subscriptions', () => {
  function setup() {
    const store = createHaEntityStore();
    store.replace({
      'light.lamp': entity('off'),
      'light.hall': entity('off'),
      'switch.plug': entity('off'),
      'sensor.power': entity('100'),
    });
    const log = createRenderLog();
    const view = render(<Shell store={store} log={log} />);
    return { store, log, view };
  }

  it('re-renders only the subscribers of the entity that changed', () => {
    const { store, log, view } = setup();
    const base = ['shell', 'lamp', 'plug', 'pair', 'lightsOn', 'switches', 'page'].map((name) => [name, log.count(name)]);
    expect(Object.fromEntries(base)).toEqual({ shell: 1, lamp: 1, plug: 1, pair: 1, lightsOn: 1, switches: 1, page: 1 });

    // A power sensor nobody shows: only the page reading the whole map renders.
    act(() => store.patch({ 'sensor.power': entity('101') }));
    expect(log.count('shell')).toBe(1);
    expect(log.count('lamp')).toBe(1);
    expect(log.count('plug')).toBe(1);
    expect(log.count('pair')).toBe(1);
    expect(log.count('lightsOn')).toBe(1);
    expect(log.count('switches')).toBe(1);
    expect(log.count('page')).toBe(2);

    // The lamp: its own subscriber, the pair and the lights count, not the plug.
    act(() => store.patch({ 'light.lamp': entity('on') }));
    expect(view.getByTestId('lamp').textContent).toBe('on');
    expect(view.getByTestId('lights-on').textContent).toBe('1');
    expect(log.count('shell')).toBe(1);
    expect(log.count('lamp')).toBe(2);
    expect(log.count('plug')).toBe(1);
    expect(log.count('pair')).toBe(2);
    expect(log.count('lightsOn')).toBe(2);
    expect(log.count('switches')).toBe(1);
  });

  it('does not re-render when a full snapshot repeats the same data', () => {
    const { store, log } = setup();
    act(() =>
      store.replace({
        'light.lamp': entity('off'),
        'light.hall': entity('off'),
        'switch.plug': entity('off'),
        'sensor.power': entity('100'),
      }),
    );
    expect(log.count('lamp')).toBe(1);
    expect(log.count('plug')).toBe(1);
    expect(log.count('page')).toBe(1);
  });

  it('re-renders a selector subscriber only when its selection changes', () => {
    const { store, log } = setup();
    // The hall light turns on and off again: the count moves twice.
    act(() => store.patch({ 'light.hall': entity('on') }));
    act(() => store.patch({ 'light.hall': entity('on'), 'sensor.power': entity('99') }));
    expect(log.count('lightsOn')).toBe(2);
    act(() => store.patch({ 'light.hall': entity('off') }));
    expect(log.count('lightsOn')).toBe(3);
    // The switches map kept its identity through all of it.
    expect(log.count('switches')).toBe(1);
  });

  it('shows what the overlay lays over the states', () => {
    const { store, log, view } = setup();
    act(() => store.setOverlay((states) => ({ ...states, 'switch.plug': { ...states['switch.plug'], state: 'on' } })));
    expect(view.getByTestId('plug').textContent).toBe('on');
    expect(log.count('plug')).toBe(2);
    expect(log.count('lamp')).toBe(1);
    expect(store.getRawEntity('switch.plug')?.state).toBe('off');
  });
});
