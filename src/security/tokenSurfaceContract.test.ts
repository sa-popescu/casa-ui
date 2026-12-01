// @vitest-environment node

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  findTokenSurfaceViolations,
  findTokenSurfaceViolationsIn,
  TOKEN_SURFACE_RULES,
  withoutComments,
} from '../../scripts/token-surface-contract.mjs';
import { must } from '../test/must';

const projectDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// A page that has no business with a session.
const ELSEWHERE = 'src/pages/Somewhere.tsx';

const ruleNamed = (id: string) => must(TOKEN_SURFACE_RULES.find((rule) => rule.id === id), `the rule ${id}`);
const violationsOf = (source: string, path = ELSEWHERE) => findTokenSurfaceViolationsIn({ path, source });

// One line of code per thing the contract keeps to named files.
const FORBIDDEN_ELSEWHERE: Array<[string, string, string]> = [
  ['the stored session by its key', 'stored-session', `window.localStorage.getItem('hass_auth_tokens');`],
  ['the stored session by its constant', 'stored-session', `storage.getItem(HASS_TOKENS_KEY);`],
  ['the stored session read', 'stored-session', `const tokens = await loadHassAuthTokensFromStorage();`],
  ['the stored session written', 'stored-session', `saveHassAuthTokensToStorage(tokens);`],
  ['a session stored after sign-in', 'stored-session', `persistHaOAuthSession({ hassUrl, clientId, tokens });`],
  ['the stored session deleted', 'stored-session-delete', `clearHassAuthTokensStorage();`],
  ['the pasted token read', 'pasted-token-record', `const { token } = loadHaLiveConfig();`],
  ['the pasted token written', 'pasted-token-record', `saveHaLiveConfig({ url, token, rememberToken: true });`],
  ['a sign-in started', 'sign-in', `window.location.assign(buildHaOAuthAuthorizeUrl({ hassUrl, clientId, redirectUri, state }));`],
  ['a sign-in finished', 'sign-in', `const tokens = await exchangeHaOAuthCode({ hassUrl, clientId, code });`],
  ['the token endpoint', 'sign-in', 'await fetch(`${hassUrl}/auth/token`, { method: "POST", body });'],
  ['the revoke endpoint', 'sign-in', 'await fetch(`${hassUrl}/auth/revoke`, { method: "POST", body });'],
  ['a session built by the library', 'library-session', `const auth = await getAuth({ hassUrl });`],
  ['a connection opened by the library', 'library-session', `const connection = await createConnection({ auth });`],
  ['a session built from a pasted token', 'library-session', `const auth = createLongLivedTokenAuth(url, token);`],
  ['the library\'s Auth class', 'library-session', `import { type Auth, type HassEntities } from 'home-assistant-js-websocket';`],
  ['the library\'s stored session type', 'library-session', `import type { AuthData } from 'home-assistant-js-websocket';`],
  ['an access token read', 'token-value', `const token = connection.options.auth.accessToken;`],
  ['a stored access token read', 'token-value', `const token = stored.access_token;`],
  ['a refresh token read', 'token-value', `send(auth.data.refresh_token);`],
  ['a token renewed', 'token-value', `await auth.refreshAccessToken();`],
  ['a session revoked', 'token-value', `await auth.revoke();`],
  ['an Authorization header', 'authorization-header', 'await fetch(url, { headers: { Authorization: `Bearer ${token}` } });'],
  ['a signed path', 'signed-path', `await callApi({ type: 'auth/sign_path', path: '/api/camera_proxy/camera.door' });`],
  ['a socket of its own', 'own-socket', 'const socket = new WebSocket(`${wsUrl}/api/websocket`);'],
  ['a socket of its own through window', 'own-socket', `const socket = new window.WebSocket(url);`],
  ['Home Assistant\'s own stored session', 'foreign-store', `const tokens = JSON.parse(localStorage.hassTokens);`],
  ['the page\'s cookies', 'foreign-store', `const cookies = document.cookie;`],
  ['the page\'s cookies compared', 'foreign-store', `if (document.cookie === '') return;`],
  ['a cookie written', 'ingress-cookie', `document.cookie = 'ingress_session=x';`],
];

describe('where Casa UI touches a Home Assistant session', () => {
  it('is only in the files the contract names', () => {
    expect(findTokenSurfaceViolations({ projectDirectory })).toEqual([]);
  }, 60_000);

  it.each(FORBIDDEN_ELSEWHERE)('refuses %s in any other file', (_name, ruleId, line) => {
    const violations = violationsOf(`export function leak() {\n  ${line}\n}\n`);

    expect(violations.some((violation) => violation.includes(`(${ruleId})`)), violations.join('\n') || 'nothing found').toBe(true);
    expect(violations.every((violation) => violation.startsWith(`${ELSEWHERE}:2:`))).toBe(true);
  });

  it.each(FORBIDDEN_ELSEWHERE)('lets %s stand in a file named for it', (_name, ruleId, line) => {
    const rule = ruleNamed(ruleId);
    const home = rule.allowed[0] ?? rule.exceptions?.[0]?.file;
    // Two rules name no file at all: nobody may do that anywhere.
    if (!home) {
      expect(['own-socket', 'foreign-store']).toContain(ruleId);
      return;
    }

    const violations = violationsOf(`export function fine() {\n  ${line}\n}\n`, home);

    expect(violations.filter((violation) => violation.includes(`(${ruleId})`))).toEqual([]);
  });

  it('does not read comments', () => {
    const source = [
      `// The old code read hass_auth_tokens and called clearHassAuthTokensStorage() here.`,
      `/* new WebSocket(url) and document.cookie are not for this file either. */`,
      `export function Page() {`,
      `  /** Sends no Authorization header: getAuth and auth/sign_path live elsewhere. */`,
      `  return <p>ok</p>; // refresh_token`,
      `}`,
    ].join('\n');

    expect(violationsOf(source)).toEqual([]);
  });

  it('reads what stands between JSX tags, where two slashes are not a comment', () => {
    const source = `export const Page = () => <p>http://example.test {document.cookie}</p>;\n`;

    expect(violationsOf(source)).toHaveLength(1);
    expect(withoutComments(source, ELSEWHERE)).toBe(source);
  });

  it('reads text inside strings and templates', () => {
    expect(violationsOf('export const key = "hass_auth_tokens";\n')).toHaveLength(1);
    expect(violationsOf('export const address = `${base}/auth/token`;\n')).toHaveLength(1);
  });

  it('takes a page\'s own refresh counter for what it is', () => {
    const source = [
      `export function useFeed() {`,
      `  const [refreshToken, setRefreshToken] = useState(0);`,
      `  return { refreshToken, setRefreshToken };`,
      `}`,
    ].join('\n');

    expect(violationsOf(source)).toEqual([]);
  });

  it('lets any file import the library\'s harmless types', () => {
    const source = `import type { HassEntities, HassEntity, Connection } from 'home-assistant-js-websocket';\nexport type States = HassEntities;\n`;

    expect(violationsOf(source)).toEqual([]);
  });
});

describe('the lists the contract holds', () => {
  it('let four files delete the stored session, each for a reason written beside it', () => {
    expect(ruleNamed('stored-session-delete').allowed).toEqual([
      'src/services/haLive.ts',
      'src/hooks/useHaLiveConnection.ts',
      'src/components/dashboard/mainboard/useOAuthFlow.ts',
      'src/components/onboarding/experience/useOnboardingSignIn.ts',
    ]);
  });

  it('let nobody open a socket of its own, read cookies or read Home Assistant\'s own session', () => {
    expect(ruleNamed('own-socket').allowed).toEqual([]);
    expect(ruleNamed('foreign-store').allowed).toEqual([]);
  });

  it('let one file write a cookie: the add-on ingress session', () => {
    expect(ruleNamed('ingress-cookie').allowed).toEqual(['src/services/haIngressSession.ts']);
  });

  it('let one file send an Authorization header, and date the one that still does', () => {
    const rule = ruleNamed('authorization-header');
    expect(rule.allowed).toEqual(['src/hooks/useHaLiveConnection.ts']);
    expect(must(rule.exceptions, 'the exceptions').map((exception) => exception.file)).toEqual([
      'src/components/dashboard/mainboard/useSensorHistory.ts',
    ]);
    for (const exception of must(rule.exceptions, 'the exceptions')) {
      expect(exception.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(exception.ends.length).toBeGreaterThan(20);
    }
  });

  it('name every rule once', () => {
    const ids = TOKEN_SURFACE_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
