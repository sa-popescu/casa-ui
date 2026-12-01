import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EBLOC_MESSAGE_TYPES, eblocErrorCode, parseEblocAccounts, parseEblocApartments } from './eblocProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeHaAdmin.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage, ALLOWED_WS_TYPES };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
    ALLOWED_WS_TYPES: Set<string>;
  };
  return factory();
}

const bridge = loadBridge();
const SIGN_IN = { username: 'andrei@example.com', password: 'secret' };

const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the list', { type: 'casaui/ebloc/list' }, true],
  ['the list with a filter', { type: 'casaui/ebloc/list', username: 'x@y.z' }, false],
  ['the apartments of an account', { type: 'casaui/ebloc/apartments', ...SIGN_IN }, true],
  ['the apartments without a password', { type: 'casaui/ebloc/apartments', username: 'andrei@example.com' }, false],
  ['the apartments with an empty password', { type: 'casaui/ebloc/apartments', username: 'andrei@example.com', password: '' }, false],
  ['an address on two lines', { type: 'casaui/ebloc/apartments', username: 'a@b.c\nx', password: 'p' }, false],
  ['an apartment added', { type: 'casaui/ebloc/add', ...SIGN_IN, apartment: '1024_12' }, true],
  ['an apartment key with a path', { type: 'casaui/ebloc/add', ...SIGN_IN, apartment: '../1' }, false],
  ['an apartment added with its ids apart', { type: 'casaui/ebloc/add', ...SIGN_IN, apartment: '1024_12', association: '1024' }, false],
  ['a new password', { type: 'casaui/ebloc/update', subentry_id: '01JABCDEF', ...SIGN_IN }, true],
  ['a new password for a strange id', { type: 'casaui/ebloc/update', subentry_id: 'a/b', ...SIGN_IN }, false],
  ['an apartment removed', { type: 'casaui/ebloc/remove', subentry_id: '01JABCDEF' }, true],
  ['every apartment removed', { type: 'casaui/ebloc/remove' }, false],
  ['an unknown command', { type: 'casaui/ebloc/password' }, false],
];

describe('panel bridge: e-bloc.ro', () => {
  it('allows the same commands on both sides, and only to administrators in the app', () => {
    for (const type of EBLOC_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(true);
    }
    expect([...bridge.ALLOWED_WS_TYPES].filter((type) => type.startsWith('casaui/ebloc/')).sort()).toEqual(
      [...EBLOC_MESSAGE_TYPES].sort(),
    );
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});

describe('e-bloc.ro answers', () => {
  it('reads the apartments and never trusts a strange row', () => {
    expect(
      parseEblocAccounts({
        accounts: [
          {
            subentry_id: 'abc',
            title: 'Ap. 12',
            username: 'andrei@example.com',
            status: 'auth_failed',
            amount_due: 420.41,
            payment_due_date: '2026-12-20',
            meters: 2,
            reading_open: true,
            entity_ids: ['sensor.date_client', 3],
          },
          { title: 'no id' },
          { subentry_id: 'def', status: 'weird' },
        ],
      }),
    ).toEqual([
      {
        subentryId: 'abc',
        title: 'Ap. 12',
        username: 'andrei@example.com',
        status: 'auth_failed',
        amountDue: 420.41,
        paymentDueDate: '2026-12-20',
        meters: 2,
        readingOpen: true,
        entityIds: ['sensor.date_client'],
      },
      {
        subentryId: 'def',
        title: 'def',
        username: '',
        status: 'error',
        amountDue: null,
        paymentDueDate: null,
        meters: 0,
        readingOpen: false,
        entityIds: [],
      },
    ]);
    expect(parseEblocAccounts({})).toBeNull();
    expect(
      parseEblocApartments({ apartments: [{ key: '1024_12', title: 'Ap. 12', added: true }, { key: 'x', title: 'bad' }] }),
    ).toEqual([{ key: '1024_12', title: 'Ap. 12', added: true }]);
  });

  it('reads the refusal code from the message', () => {
    expect(eblocErrorCode(new Error('invalid_auth'))).toBe('invalid_auth');
    expect(eblocErrorCode({ message: 'cannot_connect' })).toBe('cannot_connect');
    expect(eblocErrorCode(new Error('Unknown error'))).toBeNull();
  });
});
