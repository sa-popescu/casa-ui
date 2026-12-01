import type { AuthData } from 'home-assistant-js-websocket';
import {
  DEFAULT_LOCALE,
  translateForLocale,
  type AppLocale,
  type TranslationParameters,
} from '../i18n/I18nProvider';
import type { TranslationKey } from '../i18n/translations';

const STORAGE_KEY = 'ha-external-dashboard:ha-live:v1';
export const HASS_TOKENS_KEY = 'hass_auth_tokens';

export interface HaLiveConfig {
  url: string;
  token: string;
  rememberToken: boolean;
}

export type HaOAuthAuthorizeParams = {
  hassUrl: string;
  clientId: string;
  redirectUri: string;
  state: string;
  locale?: AppLocale;
};

export type HaOAuthTokenResponse = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
};

function isAuthData(value: unknown): value is AuthData {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const source = value as Record<string, unknown>;
  return (
    typeof source.hassUrl === 'string' &&
    (typeof source.clientId === 'string' || source.clientId === null) &&
    typeof source.expires === 'number' &&
    typeof source.refresh_token === 'string' &&
    typeof source.access_token === 'string' &&
    typeof source.expires_in === 'number'
  );
}

// Fired on the window when the stored session goes away, so the installed
// app's own sign-in (StandaloneGate) can show again.
export const SESSION_CLEARED_EVENT = 'casaui:session-cleared';

function announceSessionCleared() {
  window.dispatchEvent(new Event(SESSION_CLEARED_EVENT));
}

export function saveHassAuthTokensToStorage(tokens: AuthData | null) {
  if (typeof window === 'undefined') {
    return;
  }
  if (!tokens) {
    window.localStorage.removeItem(HASS_TOKENS_KEY);
    announceSessionCleared();
    return;
  }
  window.localStorage.setItem(HASS_TOKENS_KEY, JSON.stringify(tokens));
}

export async function loadHassAuthTokensFromStorage() {
  if (typeof window === 'undefined') {
    return undefined;
  }
  const raw = window.localStorage.getItem(HASS_TOKENS_KEY);
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isAuthData(parsed)) {
      window.localStorage.removeItem(HASS_TOKENS_KEY);
      return undefined;
    }
    return parsed;
  } catch {
    window.localStorage.removeItem(HASS_TOKENS_KEY);
    return undefined;
  }
}

export function clearHassAuthTokensStorage() {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(HASS_TOKENS_KEY);
  announceSessionCleared();
}

export function persistOAuthTokensAsAuthData(params: {
  hassUrl: string;
  clientId: string;
  tokens: HaOAuthTokenResponse;
}) {
  const data: AuthData = {
    hassUrl: normalizeHassUrl(params.hassUrl),
    clientId: params.clientId,
    access_token: params.tokens.accessToken,
    refresh_token: params.tokens.refreshToken,
    expires_in: params.tokens.expiresIn,
    expires: Date.now() + params.tokens.expiresIn * 1000,
  };
  saveHassAuthTokensToStorage(data);
  return data;
}

export function persistHaOAuthSession(params: {
  hassUrl: string;
  clientId: string;
  tokens: HaOAuthTokenResponse;
}) {
  const authData = persistOAuthTokensAsAuthData(params);
  // OAuth uses HA's refreshable auth store. Keeping its short-lived access
  // token in the manual-token configuration would disable refresh handling
  // and could persist the token when "remember token" was previously enabled.
  saveHaLiveConfig({
    url: authData.hassUrl,
    token: '',
    rememberToken: false,
  });
  return authData;
}

export const defaultHaLiveConfig: HaLiveConfig = {
  url: 'http://homeassistant.local:8123',
  token: '',
  rememberToken: false,
};

// Why an address was refused, for screens that word it themselves instead of
// showing `error`, which is already translated for the locale passed in.
export type HassUrlErrorCode =
  | 'required'
  | 'incomplete'
  | 'scheme'
  | 'credentials'
  | 'query'
  | 'https_required';

export type HassUrlValidation =
  | { ok: true; url: string; warning?: string }
  | { ok: false; error: string; code: HassUrlErrorCode };

/**
 * This service has no React context, so callers hand it the active locale.
 * English is used when they do not, which matches the application default.
 */
function message(locale: AppLocale, key: TranslationKey, parameters?: TranslationParameters) {
  return translateForLocale(locale, key, parameters);
}

function isPrivateIpv4(hostname: string) {
  const parts = hostname.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  // Exactly four parts, checked above.
  return (
    parts[0] === 10 ||
    parts[0] === 127 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

export function isLocalHassHostname(hostname: string) {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized.endsWith('.local') ||
    (!normalized.includes('.') && !normalized.includes(':')) ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80:') ||
    isPrivateIpv4(normalized)
  );
}

export function validateHassUrl(rawUrl: string, locale: AppLocale = DEFAULT_LOCALE): HassUrlValidation {
  const candidate = rawUrl.trim();
  if (!candidate) {
    return { ok: false, code: 'required', error: message(locale, 'platform.haLive.urlRequired') };
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, code: 'incomplete', error: message(locale, 'platform.haLive.urlIncomplete') };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, code: 'scheme', error: message(locale, 'platform.haLive.urlSchemeUnsupported') };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'credentials', error: message(locale, 'platform.haLive.urlCredentials') };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, code: 'query', error: message(locale, 'platform.haLive.urlQueryFragment') };
  }
  if (parsed.protocol === 'http:' && !isLocalHassHostname(parsed.hostname)) {
    return { ok: false, code: 'https_required', error: message(locale, 'platform.haLive.httpsRequired') };
  }
  const normalized = parsed.toString().replace(/\/+$/, '');
  return {
    ok: true,
    url: normalized,
    ...(parsed.protocol === 'http:'
      ? { warning: message(locale, 'platform.haLive.httpWarning') }
      : null),
  };
}

export function normalizeHassUrl(url: string) {
  const validation = validateHassUrl(url);
  return validation.ok ? validation.url : '';
}

export function buildHaOAuthAuthorizeUrl({
  hassUrl,
  clientId,
  redirectUri,
  state,
  locale = DEFAULT_LOCALE,
}: HaOAuthAuthorizeParams) {
  const normalizedUrl = normalizeHassUrl(hassUrl);
  if (!normalizedUrl) {
    throw new Error(message(locale, 'platform.haLive.urlInvalid'));
  }
  if (!clientId.trim()) {
    throw new Error(message(locale, 'platform.haLive.oauthClientIdInvalid'));
  }
  if (!redirectUri.trim()) {
    throw new Error(message(locale, 'platform.haLive.oauthRedirectInvalid'));
  }

  const url = new URL(`${normalizedUrl}/auth/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId.trim());
  url.searchParams.set('redirect_uri', redirectUri.trim());
  url.searchParams.set('state', state);
  return url.toString();
}

function normalizeOAuthTokenPayload(payload: unknown, locale: AppLocale): HaOAuthTokenResponse {
  if (!payload || typeof payload !== 'object') {
    throw new Error(message(locale, 'platform.haLive.oauthResponseInvalid'));
  }

  const source = payload as Record<string, unknown>;
  const accessToken = typeof source.access_token === 'string' ? source.access_token.trim() : '';
  const refreshToken = typeof source.refresh_token === 'string' ? source.refresh_token.trim() : '';
  const expiresIn =
    typeof source.expires_in === 'number'
      ? source.expires_in
      : typeof source.expires_in === 'string'
        ? Number.parseInt(source.expires_in, 10)
        : NaN;
  const tokenType = typeof source.token_type === 'string' ? source.token_type : 'Bearer';

  if (!accessToken) {
    throw new Error(message(locale, 'platform.haLive.oauthNoAccessToken'));
  }
  if (!refreshToken) {
    throw new Error(message(locale, 'platform.haLive.oauthNoRefreshToken'));
  }
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error(message(locale, 'platform.haLive.oauthExpiresInInvalid'));
  }

  return {
    accessToken,
    refreshToken,
    expiresIn: Math.round(expiresIn),
    tokenType,
  };
}

function parseOAuthErrorPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const source = payload as Record<string, unknown>;
  const description =
    typeof source.error_description === 'string' && source.error_description.trim().length > 0
      ? source.error_description
      : typeof source.error === 'string' && source.error.trim().length > 0
        ? source.error
        : null;
  return description;
}

export async function exchangeHaOAuthCode(params: {
  hassUrl: string;
  clientId: string;
  code: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  locale?: AppLocale;
}) {
  const locale = params.locale ?? DEFAULT_LOCALE;
  const normalizedUrl = normalizeHassUrl(params.hassUrl);
  if (!normalizedUrl) {
    throw new Error(message(locale, 'platform.haLive.urlInvalid'));
  }
  const clientId = params.clientId.trim();
  const code = params.code.trim();
  if (!clientId) {
    throw new Error(message(locale, 'platform.haLive.oauthClientIdMissing'));
  }
  if (!code) {
    throw new Error(message(locale, 'platform.haLive.oauthCodeMissing'));
  }

  const tokenEndpoint = `${normalizedUrl}/auth/token`;
  const timeoutMs = Math.max(5000, params.timeoutMs ?? 15000);
  const requestAbortController = new AbortController();
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;

  const handleExternalAbort = () => {
    requestAbortController.abort();
  };
  if (params.signal) {
    if (params.signal.aborted) {
      requestAbortController.abort();
    } else {
      params.signal.addEventListener('abort', handleExternalAbort, { once: true });
    }
  }

  timeoutId = globalThis.setTimeout(() => {
    requestAbortController.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
      }).toString(),
      signal: requestAbortController.signal,
    });
  } catch {
    if (params.signal?.aborted) {
      throw new Error(message(locale, 'platform.haLive.oauthCancelled'));
    }
    if (requestAbortController.signal.aborted) {
      throw new Error(message(locale, 'platform.haLive.oauthTimeout', { endpoint: tokenEndpoint }));
    }
    throw new Error(message(locale, 'platform.haLive.oauthUnreachable', { endpoint: tokenEndpoint }));
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
    if (params.signal) {
      params.signal.removeEventListener('abort', handleExternalAbort);
    }
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const description = parseOAuthErrorPayload(payload);
    if (description && /invalid code/i.test(description)) {
      throw new Error(message(locale, 'platform.haLive.oauthCodeInvalid'));
    }
    throw new Error(description ?? message(locale, 'platform.haLive.oauthFailed', { status: response.status }));
  }

  return normalizeOAuthTokenPayload(payload, locale);
}

export function loadHaLiveConfig(): HaLiveConfig {
  if (typeof window === 'undefined') {
    return defaultHaLiveConfig;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return defaultHaLiveConfig;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<HaLiveConfig>;
    return {
      url: parsed.url ?? defaultHaLiveConfig.url,
      token: parsed.token ?? '',
      rememberToken: parsed.rememberToken ?? false,
    };
  } catch {
    return defaultHaLiveConfig;
  }
}

export function saveHaLiveConfig(config: HaLiveConfig) {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      url: config.url,
      token: config.rememberToken ? config.token : '',
      rememberToken: config.rememberToken,
    }),
  );
}

export function clearHaLiveConfigStorage() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(STORAGE_KEY);
}
