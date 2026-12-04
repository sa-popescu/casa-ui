import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIGI_MESSAGE_TYPES, digiErrorCode, parseDigiAccounts, parseDigiSignInStep } from './digiProtocol';
import { validatePanelApiMessage } from './panelBridgeAllowList';
import { isDashboardAdministrativeApiMessage } from '../security/dashboardAccess';
import { must } from '../test/must';

// Evaluates the bridge that actually ships, like panelBridgeEbloc.test.ts.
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
const LOGIN_ID = '0123456789abcdef0123456789abcdef';

const MESSAGES: Array<[string, Record<string, unknown>, boolean]> = [
  ['the list', { type: 'casaui/digi/list' }, true],
  ['the list with a filter', { type: 'casaui/digi/list', username: 'x@y.z' }, false],
  ['a sign-in', { type: 'casaui/digi/sign_in', ...SIGN_IN }, true],
  ['a sign-in that renews an account', { type: 'casaui/digi/sign_in', ...SIGN_IN, subentry_id: '01JABCDEF' }, true],
  ['a sign-in for a strange id', { type: 'casaui/digi/sign_in', ...SIGN_IN, subentry_id: 'a/b' }, false],
  ['a sign-in without a password', { type: 'casaui/digi/sign_in', username: 'andrei@example.com' }, false],
  ['an address on two lines', { type: 'casaui/digi/sign_in', username: 'a@b.c\nx', password: 'p' }, false],
  ['a code sent', { type: 'casaui/digi/send_code', login_id: LOGIN_ID, method: '0' }, true],
  ['a code sent to a phone number', { type: 'casaui/digi/send_code', login_id: LOGIN_ID, method: '0722000000' }, false],
  ['a code sent for a short id', { type: 'casaui/digi/send_code', login_id: 'abc', method: '0' }, false],
  ['a code', { type: 'casaui/digi/verify', login_id: LOGIN_ID, code: '123456' }, true],
  ['a code with a script', { type: 'casaui/digi/verify', login_id: LOGIN_ID, code: '<b>1</b>' }, false],
  ['an address', { type: 'casaui/digi/address', login_id: LOGIN_ID, address: '1' }, true],
  ['an address by its text', { type: 'casaui/digi/address', login_id: LOGIN_ID, address: 'Str. Mare' }, false],
  ['an account removed', { type: 'casaui/digi/remove', subentry_id: '01JABCDEF' }, true],
  ['every account removed', { type: 'casaui/digi/remove' }, false],
  ['an unknown command', { type: 'casaui/digi/password' }, false],
];

describe('panel bridge: DIGI', () => {
  it('allows the same commands on both sides, and only to administrators in the app', () => {
    for (const type of DIGI_MESSAGE_TYPES) {
      expect(bridge.ALLOWED_WS_TYPES.has(type)).toBe(true);
      expect(isDashboardAdministrativeApiMessage({ type })).toBe(true);
    }
    expect([...bridge.ALLOWED_WS_TYPES].filter((type) => type.startsWith('casaui/digi/')).sort()).toEqual(
      [...DIGI_MESSAGE_TYPES].sort(),
    );
  });

  it.each(MESSAGES)('decides %s the same way as the app', (_label, message, expected) => {
    expect(bridge.isValidWsMessage(message)).toBe(expected);
    expect(validatePanelApiMessage(message)).toBe(expected);
  });
});

describe('DIGI answers', () => {
  it('reads the accounts, trusting nothing', () => {
    expect(
      parseDigiAccounts({
        accounts: [
          {
            subentry_id: '01J',
            title: 'andrei@example.com',
            username: 'andrei@example.com',
            address: 'Str. Sălaj 261',
            status: 'signed_out',
            amount_due: 65.5,
            next_due_date: '2026-12-16',
            unpaid: 1,
            latest: { number: 'FDB-9002', amount: 65.5, issue_date: '2026-11-16', due_date: '2026-12-16', unpaid: true },
            entity_ids: ['sensor.digi_de_plata', 3],
          },
          { title: 'no id' },
          { subentry_id: '02J', status: 'weird' },
        ],
      }),
    ).toEqual([
      {
        subentryId: '01J',
        title: 'andrei@example.com',
        username: 'andrei@example.com',
        address: 'Str. Sălaj 261',
        status: 'signed_out',
        amountDue: 65.5,
        nextDueDate: '2026-12-16',
        unpaid: 1,
        latest: { number: 'FDB-9002', amount: 65.5, issueDate: '2026-11-16', dueDate: '2026-12-16', unpaid: true },
        entityIds: ['sensor.digi_de_plata'],
      },
      {
        subentryId: '02J',
        title: '02J',
        username: '',
        address: null,
        status: 'error',
        amountDue: null,
        nextDueDate: null,
        unpaid: 0,
        latest: null,
        entityIds: [],
      },
    ]);
    expect(parseDigiAccounts({})).toBeNull();
  });

  it('reads each step of a sign-in', () => {
    expect(
      parseDigiSignInStep({
        login_id: LOGIN_ID,
        step: 'method',
        methods: [
          { id: '0', kind: 'sms', label: '07** *** 123' },
          { id: '1', kind: 'email', label: '' },
          { id: 'x', kind: 'sms', label: 'bad' },
        ],
      }),
    ).toEqual({
      step: 'method',
      loginId: LOGIN_ID,
      methods: [
        { id: '0', kind: 'sms', label: '07** *** 123' },
        { id: '1', kind: 'email', label: '' },
      ],
    });
    expect(parseDigiSignInStep({ login_id: LOGIN_ID, step: 'code', method: '0' })).toEqual({ step: 'code', loginId: LOGIN_ID, method: '0' });
    expect(parseDigiSignInStep({ login_id: LOGIN_ID, step: 'address', addresses: [{ id: '0', label: 'A' }] })).toEqual({
      step: 'address',
      loginId: LOGIN_ID,
      addresses: [{ id: '0', label: 'A' }],
    });
    expect(parseDigiSignInStep({ step: 'done', subentry_id: '01J' })).toEqual({ step: 'done', subentryId: '01J' });
    expect(parseDigiSignInStep({ login_id: 'short', step: 'code' })).toBeNull();
    expect(parseDigiSignInStep({ login_id: LOGIN_ID, step: 'address', addresses: [] })).toBeNull();
  });

  it('names a refusal by its code', () => {
    expect(digiErrorCode(new Error('invalid_code'))).toBe('invalid_code');
    expect(digiErrorCode({ message: 'expired' })).toBe('expired');
    expect(digiErrorCode(new Error('Something else'))).toBeNull();
  });
});
