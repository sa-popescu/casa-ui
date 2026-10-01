/**
 * What a client error report may carry, and nothing else.
 *
 * A report leaves the device, reaches Home Assistant's log and may be pasted
 * into an issue, so every text is redacted before it is kept: origins (a
 * remote access host names the house), query strings and fragments with
 * parameters, everything after `token=` or `code=` on its line, other secret
 * assignments, bearer tokens, JWTs and long opaque ids (relay sessions,
 * fingerprints, device ids). Reports are built from error messages and stack
 * frames only, never from entity states or other data of the house.
 *
 * The integration applies the same rules again (client_reports.py).
 */

// eslint-disable-next-line no-control-regex -- control characters are what it removes
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const URL_ORIGIN = /\b(?:https?|wss?|blob:https?):\/\/[^/\s)"'<>]+/gi;
// A frame's ":line:column" after the query string is kept.
const QUERY = /[?#](?=[\w.%-]+=)[^\s)"'<>]*?(:\d+:\d+)?(?=[\s)"'<>]|$)/g;
const TOKEN_OR_CODE = /\b(\w*(?:token|code))=[^\n]*/gi;
const SECRET_ASSIGNMENT = /\b(\w*(?:password|passwd|secret|api_?key|auth_?sig|signature|state))=[^\s&#"'<>]*/gi;
const BEARER = /\bbearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const OPAQUE_ID = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g;

/** The redaction rules, on text that may span several lines. */
export function redactClientText(text: string): string {
  return text
    .replace(URL_ORIGIN, '')
    .replace(QUERY, (_match, frame: string | undefined) => frame ?? '')
    .replace(TOKEN_OR_CODE, (_match, name: string) => `${name}=[redacted]`)
    .replace(SECRET_ASSIGNMENT, (_match, name: string) => `${name}=[redacted]`)
    .replace(BEARER, 'Bearer [redacted]')
    .replace(JWT, '[redacted]')
    .replace(OPAQUE_ID, '[redacted]');
}

function oneLine(text: string): string {
  return text.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
}

function isHighSurrogate(code: number) {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number) {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * A lone surrogate is not valid UTF-8, and the integration refuses a report
 * that contains one. Written as a loop: a lookbehind in a regular expression
 * is a syntax error for the older Safari on some wall tablets.
 */
function wellFormedText(text: string): string {
  let result = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (isHighSurrogate(code) && isLowSurrogate(text.charCodeAt(index + 1))) {
      result += text.charAt(index) + text.charAt(index + 1);
      index += 1;
    } else {
      result += isHighSurrogate(code) || isLowSurrogate(code) ? '�' : text.charAt(index);
    }
  }
  return result;
}

/** Cut to `max` UTF-16 units without splitting a surrogate pair. */
export function truncateText(text: string, max: number): string {
  const wellFormed = wellFormedText(text);
  if (wellFormed.length <= max) return wellFormed;
  let end = max - 1;
  if (isHighSurrogate(wellFormed.charCodeAt(end - 1))) end -= 1;
  return `${wellFormed.slice(0, end)}…`;
}

export function redactClientMessage(text: string, max: number): string {
  return truncateText(oneLine(redactClientText(text)), max);
}

/** The first `maxLines` frames, each redacted and on one line, within `maxChars`. */
export function redactClientStack(stack: string, maxChars: number, maxLines: number): string | null {
  const lines: string[] = [];
  let length = 0;
  for (const raw of stack.split(/\r?\n/)) {
    if (lines.length >= maxLines) break;
    const line = truncateText(oneLine(redactClientText(raw)), 300);
    if (!line) continue;
    const added = line.length + (lines.length > 0 ? 1 : 0);
    if (length + added > maxChars) break;
    lines.push(line);
    length += added;
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

const FRAME = /^\s*at\s|@/;

/** The first stack frame: two errors with the same message and frame are one. */
export function stackTopFrame(stack: string | null): string {
  if (!stack) return '';
  return stack.split('\n').find((line) => FRAME.test(line))?.trim() ?? '';
}

const ROUTE_SEGMENT = /^[A-Za-z0-9_.-]{1,40}$/;

function isIdLike(segment: string): boolean {
  return segment.length >= 16 && /\d/.test(segment) && /[A-Za-z]/.test(segment);
}

/**
 * The page as a path: no query, no fragment, no origin, and ":id" for any
 * segment that looks like an identifier or carries anything unusual.
 */
export function sanitizeClientRoute(route: string): string {
  const path = route.replace(URL_ORIGIN, '').split(/[?#]/, 1)[0] ?? '';
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((segment) => (ROUTE_SEGMENT.test(segment) && !isIdLike(segment) ? segment : ':id'));
  let sanitized = `/${segments.join('/')}`;
  while (sanitized.length > 120 && segments.length > 0) {
    segments.pop();
    sanitized = `/${segments.join('/')}`;
  }
  return sanitized;
}

const BROWSERS: Array<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
  [/\bOPR\/(\d+)/, 'Opera'],
  [/\bSamsungBrowser\/(\d+)/, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
  [/; wv\).*?\bChrome\/(\d+)/, 'WebView'],
  [/\b(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
  [/\bVersion\/(\d+)[\d.]*.*\bSafari\//, 'Safari'],
];

function operatingSystem(userAgent: string): string | null {
  const android = /\bAndroid (\d+)/.exec(userAgent);
  if (android) return `Android ${android[1]}`;
  const ios = /\b(?:iPhone|iPad|iPod)\b.*?\bOS (\d+)_/.exec(userAgent) ?? /\biOS (\d+)/.exec(userAgent);
  if (ios) return `iOS ${ios[1]}`;
  if (/\bCrOS\b/.test(userAgent)) return 'ChromeOS';
  if (/\bWindows NT\b/.test(userAgent)) return 'Windows';
  if (/\bMac OS X\b|\bMacintosh\b/.test(userAgent)) return 'macOS';
  if (/\bLinux\b/.test(userAgent)) return 'Linux';
  return null;
}

/**
 * The browser family and the system, e.g. "Chrome 131 / Android 14": enough
 * to tell the wall tablet from a phone, without the model or build numbers.
 */
export function userAgentFamily(userAgent: string): string {
  let browser: string | null = null;
  if (/\bHome ?Assistant\/\d/.test(userAgent)) {
    browser = 'Home Assistant app';
  } else {
    for (const [pattern, name] of BROWSERS) {
      const match = pattern.exec(userAgent);
      if (match) {
        browser = `${name} ${match[1]}`;
        break;
      }
    }
  }
  const family = [browser, operatingSystem(userAgent)].filter(Boolean).join(' / ');
  return family.replace(/[^A-Za-z0-9 ./_()-]/g, '').slice(0, 80) || 'Unknown browser';
}
