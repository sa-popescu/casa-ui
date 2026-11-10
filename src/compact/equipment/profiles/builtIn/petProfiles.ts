import type { ApplianceProfile, SlotSpec } from '../profileTypes';

/**
 * The self-cleaning litter box and the pet feeder. Their parts are found by
 * the names the integration gives them, which stay in English whatever the
 * language of the house (the Romanian ones are the hand-written definition's).
 *
 * A name alone ("Litiera", "Hrănitor") is weak evidence: the smart plug a
 * litter box is plugged into is often named after it. The entities only a
 * litter box or a feeder has are what make one.
 */

const one = (domain: string, name: string): SlotSpec => ({ find: [{ domain: [domain], name }], visible: 'any' });

export const litterProfile: ApplianceProfile = {
  id: 'litter',
  name: { key: 'equipment.profile.litter' },
  icon: 'cat',
  order: 70,
  match: {
    require: [[{ text: 'litter|litier' }, { entity: { name: 'induction.?clean' }, includeHidden: true }]],
    base: 100,
    signals: [
      { when: { entity: { name: 'induction.?clean' }, includeHidden: true }, weight: 400 },
      { when: { entity: { domain: ['button'], name: '^clean$|(^|_)clean$' }, includeHidden: true }, weight: 100 },
    ],
  },
  slots: {
    weight: one('sensor', 'weight|greutate'),
    uses: one('sensor', 'daily.?uses|utiliz'),
    time: one('sensor', 'daily.?time|timp'),
    clean: one('button', '^clean$|(^|_)clean$'),
    empty: one('button', 'empty|gole'),
    deodorize: one('button', '^deodori|(^|_)deodorize$'),
    calibrate: one('button', 'calibrat'),
    autoClean: one('switch', 'induction.?clean'),
    autoDeodorize: one('switch', 'auto.?deodori'),
    delay: one('number', 'clean.?delay'),
    interval: one('number', 'clean.?interval'),
    sensitivity: one('number', 'sensitiv'),
    capacity: one('number', 'capacity'),
    sand: one('number', 'sand'),
    childLock: { find: [{ domain: ['lock'] }], visible: 'only' },
    presence: one('event', 'presence'),
    // Every event, so those that never reported are listed apart.
    events: { find: [{ domain: ['event'] }], pick: 'all', visible: 'any' },
  },
  status: 'litter',
  quick: { slot: 'clean', service: 'press', label: { key: 'equipment.litter.cleanShort' } },
  blocks: [{ type: 'litter' }],
  layout: 'wide',
};

export const feederProfile: ApplianceProfile = {
  id: 'feeder',
  name: { key: 'equipment.profile.feeder' },
  icon: 'paw-print',
  order: 60,
  match: {
    require: [[{ text: 'feeder|hr[aă]nitor' }, { entity: { name: 'manual.?feed' }, includeHidden: true }]],
    base: 100,
    signals: [{ when: { entity: { domain: ['number'], name: 'manual.?feed|(^|_)feed$' }, includeHidden: true }, weight: 400 }],
  },
  slots: {
    // Setting it to a number of portions gives a meal.
    primary: one('number', 'manual.?feed|_feed$'),
    amount: one('number', 'feed.?amount|portion'),
    status: one('sensor', 'stare|status|state'),
    last: one('sensor', 'last'),
    sensors: { find: [{ domain: ['sensor'] }], pick: 'all', visible: 'any' },
  },
  status: 'feeder',
  active: { slot: 'sensors', is: ['feeding'] },
  quick: { slot: 'primary', service: 'set_value', data: { value: 1 }, label: { key: 'equipment.feeder.feedShort' } },
  blocks: [{ type: 'feeder' }],
};
