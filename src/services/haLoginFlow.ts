// Casa UI's own sign-in, for the installed app at APP_URL_PATH.
//
// Home Assistant's login page is a flow behind /auth/login_flow: Casa UI asks
// for the same steps (user and password, then a one-time code when the
// account has one) and shows them on its own screen. The flow's last step
// answers with an authorization code, which /auth/token turns into the same
// refreshable session a redirect to /auth/authorize would have given. Nothing
// here talks to a server other than the page's own: the app lives on Home
// Assistant's address, so the session is for that address only.
import { exchangeHaOAuthCode, loadHassAuthTokensFromStorage, persistHaOAuthSession } from './haLive';
export { SESSION_CLEARED_EVENT } from './haLive';
import { APP_URL_PATH } from '../navigation/servedPaths';

/** One field of a step, as Home Assistant describes it (voluptuous_serialize). */
export type LoginField = {
  name: string;
  type: 'string' | 'select' | 'boolean' | 'integer';
  required: boolean;
  /** For a select: [value, label] pairs. */
  options: Array<[string, string]>;
};

export type LoginProvider = { type: string; id: string | null; name: string };

export type LoginStep =
  | { kind: 'form'; flowId: string; stepId: string; fields: LoginField[]; error: string | null }
  | { kind: 'done' }
  | { kind: 'aborted'; reason: string };

/** A failure the screen words itself: why, and Home Assistant's own text when it gave one. */
export class LoginFlowError extends Error {
  constructor(
    readonly code: 'network' | 'banned' | 'refused' | 'unexpected',
    detail?: string,
  ) {
    super(detail || code);
  }
}

type Fetch = typeof fetch;

/** The sign-in's identity: the page's own address, as Home Assistant's frontend uses its own. */
export function appClientId(origin = window.location.origin) {
  return `${origin}/`;
}

function appRedirectUri(origin = window.location.origin) {
  return `${origin}${APP_URL_PATH}/`;
}

async function postJson(fetcher: Fetch, url: string, body: unknown) {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
  } catch {
    throw new LoginFlowError('network');
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (response.status === 403) {
    // Home Assistant's ban after too many failed sign-ins answers 403.
    throw new LoginFlowError('banned', messageOf(payload));
  }
  if (!response.ok) {
    throw new LoginFlowError('refused', messageOf(payload));
  }
  return payload;
}

function messageOf(payload: unknown) {
  if (payload && typeof payload === 'object' && typeof (payload as { message?: unknown }).message === 'string') {
    return (payload as { message: string }).message;
  }
  return undefined;
}

export function readFields(schema: unknown): LoginField[] {
  if (!Array.isArray(schema)) return [];
  const fields: LoginField[] = [];
  for (const raw of schema) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.name !== 'string' || !item.name) continue;
    const options: Array<[string, string]> = Array.isArray(item.options)
      ? item.options
          .map((option): [string, string] | null => {
            if (Array.isArray(option) && option.length >= 2) return [String(option[0]), String(option[1])];
            if (option && typeof option === 'object') {
              const entry = option as Record<string, unknown>;
              return [String(entry.value ?? ''), String(entry.label ?? entry.value ?? '')];
            }
            return null;
          })
          .filter((option): option is [string, string] => option !== null)
      : item.options && typeof item.options === 'object'
        ? Object.entries(item.options as Record<string, unknown>).map(([value, label]) => [value, String(label)])
        : [];
    const type =
      options.length > 0 ? 'select' : item.type === 'boolean' ? 'boolean' : item.type === 'integer' ? 'integer' : 'string';
    fields.push({ name: item.name, type, required: Boolean(item.required), options });
  }
  return fields;
}

function readStep(payload: unknown): LoginStep | { kind: 'code'; code: string } {
  if (!payload || typeof payload !== 'object') throw new LoginFlowError('unexpected');
  const step = payload as Record<string, unknown>;
  if (step.type === 'create_entry') {
    if (typeof step.result !== 'string' || !step.result) throw new LoginFlowError('unexpected');
    return { kind: 'code', code: step.result };
  }
  if (step.type === 'abort') {
    return { kind: 'aborted', reason: typeof step.reason === 'string' ? step.reason : 'unknown' };
  }
  if (step.type === 'form' && typeof step.flow_id === 'string') {
    const errors = step.errors && typeof step.errors === 'object' ? (step.errors as Record<string, unknown>) : {};
    const error = Object.values(errors).find((value): value is string => typeof value === 'string') ?? null;
    return {
      kind: 'form',
      flowId: step.flow_id,
      stepId: typeof step.step_id === 'string' ? step.step_id : 'init',
      fields: readFields(step.data_schema),
      error,
    };
  }
  throw new LoginFlowError('unexpected');
}

/** The ways to sign in Home Assistant offers; the first is the usual one. */
export async function fetchLoginProviders(fetcher: Fetch = fetch): Promise<LoginProvider[]> {
  let response: Response;
  try {
    response = await fetcher('/auth/providers', { credentials: 'same-origin' });
  } catch {
    throw new LoginFlowError('network');
  }
  if (response.status === 403) throw new LoginFlowError('banned');
  if (!response.ok) throw new LoginFlowError('refused');
  const payload = (await response.json().catch(() => null)) as unknown;
  // Older Home Assistant answers the list itself, newer wraps it.
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { providers?: unknown }).providers)
      ? (payload as { providers: unknown[] }).providers
      : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .filter((item) => typeof item.type === 'string')
    .map((item) => ({
      type: String(item.type),
      id: typeof item.id === 'string' ? item.id : null,
      name: typeof item.name === 'string' ? item.name : String(item.type),
    }));
}

export async function startLoginFlow(provider: LoginProvider, fetcher: Fetch = fetch): Promise<LoginStep> {
  const step = readStep(
    await postJson(fetcher, '/auth/login_flow', {
      client_id: appClientId(),
      handler: [provider.type, provider.id],
      redirect_uri: appRedirectUri(),
      type: 'authorize',
    }),
  );
  if (step.kind === 'code') throw new LoginFlowError('unexpected');
  return step;
}

/**
 * Answers one step. The last one ends with the session stored for this
 * address, exactly where the direct connection reads it.
 */
export async function submitLoginStep(
  flowId: string,
  values: Record<string, unknown>,
  fetcher: Fetch = fetch,
): Promise<LoginStep> {
  const step = readStep(
    await postJson(fetcher, `/auth/login_flow/${encodeURIComponent(flowId)}`, {
      ...values,
      client_id: appClientId(),
    }),
  );
  if (step.kind !== 'code') return step;
  const hassUrl = window.location.origin;
  const tokens = await exchangeHaOAuthCode({ hassUrl, clientId: appClientId(), code: step.code });
  persistHaOAuthSession({ hassUrl, clientId: appClientId(), tokens });
  return { kind: 'done' };
}

/** Whether this address already has a session the app can connect with. */
export async function hasAppSession() {
  const stored = await loadHassAuthTokensFromStorage();
  return Boolean(stored && stored.hassUrl.replace(/\/+$/, '') === window.location.origin);
}
