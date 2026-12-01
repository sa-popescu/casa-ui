// Where Casa UI's own code may touch a Home Assistant session.
//
// Tokens, sign-in, sockets and Authorization headers are kept to the few
// files named below. Authentication can then be read line by line in one
// sitting, and a later feature cannot add a token read, a token delete or a
// signed path without this list changing in the same commit.
//
// It matches text, so it catches mistakes, not intent: code that wants to
// get around it can. Comments are not read, nor are tests, fixtures and the
// translation catalogs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import ts from 'typescript';

const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SOURCE_DIRECTORY = 'src';
const NOT_SHIPPED = [/\.test\.[a-z]+$/u, /\.fixture\.[a-z]+$/u, /^src\/test\//u, /^src\/i18n\//u];
const LIBRARY = 'home-assistant-js-websocket';

const HA_LIVE = 'src/services/haLive.ts';
const DIRECT_HOOK = 'src/hooks/useHaLiveConnection.ts';
const BRIDGE_ALLOW_LIST = 'src/services/panelBridgeAllowList.ts';
const OAUTH_FLOW = 'src/components/dashboard/mainboard/useOAuthFlow.ts';
const ONBOARDING = 'src/components/onboarding/experience/useOnboardingSignIn.ts';
const CONFIG_BACKUP = 'src/services/configBackup.ts';
const SETUP_JOURNEY = 'src/services/setupJourney.ts';
const APP_SIGN_IN = 'src/services/haLoginFlow.ts';

/**
 * Each rule: what it guards, the text that gives it away, and the only files
 * that may contain it. An exception is a file that still does it and should
 * not: it says since when and what ends it.
 */
export const TOKEN_SURFACE_RULES = [
  {
    id: 'stored-session',
    what: 'reads or writes the session kept in storage',
    pattern:
      /hass_auth_tokens|\bHASS_TOKENS_KEY\b|\bsaveHassAuthTokensToStorage\b|\bloadHassAuthTokensFromStorage\b|\bpersistOAuthTokensAsAuthData\b|\bpersistHaOAuthSession\b/u,
    allowed: [
      HA_LIVE, // defines the key and its helpers
      DIRECT_HOOK, // hands the helpers to the library, outside a frame only
      OAUTH_FLOW, // reconnects with the session and stores a new one after sign-in
      ONBOARDING, // stores the session of the first sign-in
      CONFIG_BACKUP, // names the key to keep it out of backups and to clear it on a reset
      SETUP_JOURNEY, // asks only whether a session is there
      APP_SIGN_IN, // the installed app's own sign-in: stores its session, asks whether there is one
    ],
  },
  {
    id: 'stored-session-delete',
    what: 'deletes the session kept in storage',
    pattern: /\bclearHassAuthTokensStorage\b/u,
    allowed: [
      HA_LIVE, // defines it
      DIRECT_HOOK, // when Home Assistant refuses the session this connection was built from
      OAUTH_FLOW, // "log in again", on a page of its own
      ONBOARDING, // "back to connection", on a page of its own
    ],
  },
  {
    id: 'pasted-token-record',
    what: 'reads or writes the address and pasted token kept in storage',
    pattern: /\bloadHaLiveConfig\b|\bsaveHaLiveConfig\b|\bclearHaLiveConfigStorage\b|ha-external-dashboard:ha-live/u,
    allowed: [HA_LIVE, 'src/hooks/useProfileSettings.ts', ONBOARDING, CONFIG_BACKUP, SETUP_JOURNEY],
  },
  {
    id: 'sign-in',
    what: 'starts or finishes a sign-in, or names one of Home Assistant\'s /auth/ endpoints',
    pattern: /\bexchangeHaOAuthCode\b|\bbuildHaOAuthAuthorizeUrl\b|\/auth\/(?:token|authorize|revoke|login_flow|providers)\b/u,
    allowed: [HA_LIVE, OAUTH_FLOW, ONBOARDING, APP_SIGN_IN],
  },
  {
    id: 'library-session',
    what: 'opens a connection or builds a session with the websocket library',
    pattern: /\bgetAuth\b|\bcreateConnection\b|\bcreateLongLivedTokenAuth\b/u,
    // The library's Auth class and its stored form, wherever they are imported.
    libraryImports: ['Auth', 'AuthData'],
    allowed: [DIRECT_HOOK, HA_LIVE],
  },
  {
    id: 'token-value',
    what: 'reads, renews or revokes a token',
    // The two camel-case names only as a property of something: a page's own
    // "refreshToken" counter is not a token.
    pattern: /\baccess_token\b|\brefresh_token\b|\.accessToken\b|\.refreshToken\b|\brefreshAccessToken\b|\.revoke\(/u,
    allowed: [
      HA_LIVE, // the sign-in's answer and the stored form
      DIRECT_HOOK, // the Authorization header of a REST call, and its renewal
      CONFIG_BACKUP, // writes both empty into a restored configuration
    ],
  },
  {
    id: 'authorization-header',
    what: 'sends an Authorization header',
    pattern: /\bAuthorization\b/u,
    allowed: [DIRECT_HOOK],
    exceptions: [
      {
        file: 'src/components/dashboard/mainboard/useSensorHistory.ts',
        since: '2026-10-08',
        ends: 'when the history fallback asks the connection instead of fetching with the pasted token',
      },
    ],
  },
  {
    id: 'signed-path',
    what: 'asks Home Assistant to sign a path',
    pattern: /auth\/sign_path/u,
    allowed: [
      BRIDGE_ALLOW_LIST, // the allow-list, and the two path shapes that may be signed
      'src/compact/radio/RadioPlayerContext.tsx', // one radio station's stream
      'src/services/liveCamera/liveCameraHass.ts', // the camera's signalling socket
    ],
  },
  {
    id: 'own-socket',
    what: 'opens a socket of its own',
    pattern: /\bnew\s+(?:window\.|globalThis\.)?WebSocket\b/u,
    allowed: [],
  },
  {
    id: 'foreign-store',
    what: 'reads Home Assistant\'s own stored session or the page\'s cookies',
    // Reading only: writing the add-on ingress cookie is the rule below.
    pattern: /\bhassTokens\b|\.cookie\b(?!\s*=[^=])/u,
    allowed: [],
  },
  {
    id: 'ingress-cookie',
    what: 'writes a cookie',
    pattern: /\.cookie\s*=[^=]/u,
    // The Supervisor's ingress session for an add-on's web interface.
    allowed: ['src/services/haIngressSession.ts'],
  },
];

function scriptKindOf(filePath) {
  const extension = extname(filePath);
  if (extension === '.tsx') return ts.ScriptKind.TSX;
  if (extension === '.jsx') return ts.ScriptKind.JSX;
  return extension === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

/** The source with every comment blanked out, line breaks kept. */
export function withoutComments(source, filePath) {
  const file = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKindOf(filePath));
  const ranges = [];
  const visit = (node) => {
    // Text between JSX tags has no comments: a "//" in it is text.
    if (node.kind !== ts.SyntaxKind.JsxText) {
      ranges.push(...(ts.getLeadingCommentRanges(source, node.getFullStart()) ?? []));
      ranges.push(...(ts.getTrailingCommentRanges(source, node.getEnd()) ?? []));
    }
    node.getChildren(file).forEach(visit);
  };
  visit(file);
  let result = source;
  for (const { pos, end } of ranges) {
    result = result.slice(0, pos) + result.slice(pos, end).replace(/[^\r\n]/gu, ' ') + result.slice(end);
  }
  return result;
}

/** The names a file imports from the websocket library, types included. */
function libraryImportsOf(code) {
  const names = [];
  const importPattern = new RegExp(`import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+['"]${LIBRARY}['"]`, 'gu');
  for (const match of code.matchAll(importPattern)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().replace(/^type\s+/u, '').split(/\s+as\s+/u)[0];
      if (name) names.push({ name, index: match.index });
    }
  }
  return names;
}

function lineOf(code, index) {
  return code.slice(0, index).split('\n').length;
}

function mayContain(rule, path) {
  return rule.allowed.includes(path) || (rule.exceptions ?? []).some((exception) => exception.file === path);
}

/** Where in one file each rule matches: [{ rule, line }]. */
function matchesIn({ path, source }) {
  // Most files match nothing; only the others are worth parsing.
  const suspects = TOKEN_SURFACE_RULES.filter(
    (rule) => rule.pattern.test(source) || (rule.libraryImports && source.includes(LIBRARY)),
  );
  if (suspects.length === 0) return [];
  const code = withoutComments(source, path);
  const found = [];
  for (const rule of suspects) {
    const match = rule.pattern.exec(code);
    if (match) {
      found.push({ rule, line: lineOf(code, match.index) });
      continue;
    }
    const imported = libraryImportsOf(code).find(({ name }) => rule.libraryImports?.includes(name));
    if (imported) found.push({ rule, line: lineOf(code, imported.index) });
  }
  return found;
}

function describeViolation(path, { rule, line }) {
  return `${path}:${line}: ${rule.what} (${rule.id}). Only the files named for it in scripts/token-surface-contract.mjs may.`;
}

/** What one file does that it may not. `path` is relative to the project, with forward slashes. */
export function findTokenSurfaceViolationsIn({ path, source }) {
  return matchesIn({ path, source })
    .filter(({ rule }) => !mayContain(rule, path))
    .map((match) => describeViolation(path, match));
}

function collectFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) return collectFiles(entryPath);
    return SCRIPT_EXTENSIONS.has(extname(entry.name)) ? [entryPath] : [];
  });
}

export function findTokenSurfaceViolations({ projectDirectory }) {
  const violations = [];
  const used = new Map(TOKEN_SURFACE_RULES.map((rule) => [rule.id, new Set()]));
  for (const filePath of collectFiles(join(projectDirectory, SOURCE_DIRECTORY))) {
    const path = relative(projectDirectory, filePath).split(sep).join('/');
    if (NOT_SHIPPED.some((pattern) => pattern.test(path))) continue;
    const source = readFileSync(filePath, 'utf8');
    for (const match of matchesIn({ path, source })) {
      if (mayContain(match.rule, path)) {
        used.get(match.rule.id).add(path);
      } else {
        violations.push(describeViolation(path, match));
      }
    }
  }
  // A file named for something it no longer does keeps a right nobody reads
  // about any more: the list has to shrink with the code.
  for (const rule of TOKEN_SURFACE_RULES) {
    for (const path of [...rule.allowed, ...(rule.exceptions ?? []).map((exception) => exception.file)]) {
      if (!existsSync(join(projectDirectory, path))) {
        violations.push(`${path}: named for "${rule.id}" but the file is gone. Remove it from scripts/token-surface-contract.mjs.`);
      } else if (!used.get(rule.id).has(path)) {
        violations.push(`${path}: named for "${rule.id}" but no longer ${rule.what}. Remove it from scripts/token-surface-contract.mjs.`);
      }
    }
  }
  return violations.sort();
}
