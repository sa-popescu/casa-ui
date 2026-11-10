import type { ApplianceProfile } from '../profileTypes';
import { OFF_STATES } from './comfortProfiles';

/**
 * The TV: Home Assistant's TV player (or the universal one put over the TV's
 * integrations), its remote, and the two buttons that cure a hung TV.
 */

const tvPlayer = { domain: ['media_player'], deviceClass: ['tv'] };

export const tvProfile: ApplianceProfile = {
  id: 'tv',
  name: { key: 'equipment.profile.tv' },
  icon: 'tv',
  order: 20,
  match: {
    // A TV player, or a remote on a device named like a TV.
    require: [
      [{ entity: tvPlayer, includeHidden: true }, { entity: { domain: ['remote'] } }],
      [{ entity: tvPlayer, includeHidden: true }, { text: '\\btv\\b|bravia|televiz' }],
    ],
    base: 200,
  },
  slots: {
    primary: { find: [tvPlayer, { domain: ['media_player'] }, { domain: ['remote'] }] },
    remote: { find: [{ domain: ['remote'] }], visible: 'only' },
    restart: { find: [{ domain: ['button'], deviceClass: ['restart'] }, { domain: ['button'], name: 'restart|reboot' }], visible: 'only' },
    terminate: { find: [{ domain: ['button'], name: 'terminate|close.?apps|opre[sș]te.?aplica' }], visible: 'only' },
    // The TV's own players behind the household's one.
    players: { find: [{ domain: ['media_player'] }], pick: 'all', visible: 'any' },
  },
  status: 'tv',
  active: { slot: 'primary', isNot: OFF_STATES },
  blocks: [{ type: 'tv' }],
  layout: 'wide',
  universalPlayer: true,
};
