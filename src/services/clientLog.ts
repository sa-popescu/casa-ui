/**
 * The app's client error reporting: one collector per page, started by
 * main.tsx before the first render (see clientLogCollector.ts for what it
 * keeps and sends, clientLogRedaction.ts for what it never sends).
 *
 * Fed by the root ErrorBoundary (render errors, stale builds), the window's
 * `error` and `unhandledrejection` events, the connection hooks (a connection
 * that keeps dropping, and the transport itself, useClientLogTransport) and
 * the device command coordinator (commands that keep failing). Until
 * installClientLogCollector runs, as in unit tests, every call is ignored.
 */
import type { ClientLogKind } from './clientLogProtocol';
import {
  createClientLogCollector,
  type ClientIssue,
  type ClientLogSource,
  type ClientLogTransport,
} from './clientLogCollector';
import { getSafeStorage, safeGetItem } from './safeStorage';

// Casa UI's own label for this device, if one is ever set here, then the
// Browser Mod id Home Assistant users give their wall tablets. Both live in
// this origin's storage; neither is a secret.
const DEVICE_LABEL_KEYS = ['casaui.deviceLabel.v1', 'browser_mod-browser-id'];
const DEVICE_LABEL_PATTERN = /^[\p{L}\p{N} _.'-]{1,60}$/u;
const STANDALONE_ROUTE = /^\/[a-z0-9-]{1,32}$/;
const CHUNK_LOAD_MESSAGE =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|loading (?:css )?chunk \S+ failed|chunkloaderror/i;
// Noise the browser raises without anything being broken.
const IGNORED_MESSAGE = /^script error\.?$|resizeobserver loop/i;
// The live camera player of the WebRTC Camera integration (video-rtc.js,
// loaded by webrtc-camera and bebe-live-card) reads `sourceBuffer.buffered`
// in an `updateend` listener that can still fire after the stream was torn
// down (leaving the baby monitor, a player restart). The browser then throws
// InvalidStateError at the window. The picture is not affected and the code
// is not Casa UI's, so it is not reported as a Casa UI crash.
const PLAYER_TEARDOWN_MESSAGE = /^InvalidStateError\b/;
// The integration imports it with its version (video-rtc.js?v=1.9.9), which
// the stack frame carries too.
const PLAYER_SCRIPT_FRAME = /\/webrtc\/video-rtc\.js(?:\?[^\s:)]*)?:\d+/;

/** The WebRTC player's harmless teardown race (see PLAYER_TEARDOWN_MESSAGE). */
export function isLiveCameraPlayerTeardownError(message: string, stack: string | null): boolean {
  return PLAYER_TEARDOWN_MESSAGE.test(message) && stack !== null && PLAYER_SCRIPT_FRAME.test(stack);
}

function readDeviceLabel(): string | null {
  const storage = getSafeStorage();
  for (const key of DEVICE_LABEL_KEYS) {
    const value = safeGetItem(storage, key)?.trim();
    if (value && DEVICE_LABEL_PATTERN.test(value)) return value;
  }
  return null;
}

function fallbackRoute(): string {
  if (typeof window === 'undefined') return '/';
  try {
    const standalone = new URLSearchParams(window.location.search).get('route');
    return standalone && STANDALONE_ROUTE.test(standalone) ? standalone : window.location.pathname;
  } catch {
    return '/';
  }
}

let installed = false;
// When the page last came back to the foreground. The Home Assistant app
// drops its connection in the background and reconnects on return, so drops
// around then are not reported (see ClientLogEnvironment.pageAway).
const PAGE_RETURN_GRACE_MS = 20_000;
let pageShownAt = 0;

function pageAway(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.visibilityState === 'hidden') return true;
  return Date.now() - pageShownAt < PAGE_RETURN_GRACE_MS;
}

const collector = createClientLogCollector({
  now: () => Date.now(),
  storage: () => getSafeStorage(),
  setTimer: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimer: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  version: () => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-dev'),
  userAgent: () => (typeof navigator === 'undefined' ? '' : navigator.userAgent),
  fallbackRoute,
  deviceLabel: readDeviceLabel,
  pageAway,
});

export function isChunkLoadMessage(message: string): boolean {
  return CHUNK_LOAD_MESSAGE.test(message);
}

/**
 * A message and a stack from whatever was thrown. Only an Error's own words
 * and frames, or Home Assistant's `{ code, message }`: other values are never
 * serialized, since they could hold anything, entity states included.
 */
export function describeThrown(thrown: unknown): { message: string; stack: string | null } {
  if (isErrorLike(thrown)) {
    const text = thrown.message.trim();
    const message = text ? `${thrown.name}: ${text}` : thrown.name;
    return { message, stack: typeof thrown.stack === 'string' ? stripMessageLines(thrown.stack) : null };
  }
  if (typeof thrown === 'string') return { message: thrown, stack: null };
  if (thrown && typeof thrown === 'object') {
    const { code, message } = thrown as { code?: unknown; message?: unknown };
    const parts = [typeof code === 'string' ? code : null, typeof message === 'string' ? message : null];
    const text = parts.filter(Boolean).join(': ');
    if (text) return { message: text, stack: null };
  }
  return { message: `Non-error value thrown (${thrown === null ? 'null' : typeof thrown})`, stack: null };
}

// An Error, or a DOMException, which is not an Error in every engine.
function isErrorLike(thrown: unknown): thrown is { name: string; message: string; stack?: unknown } {
  if (thrown instanceof Error) return true;
  if (typeof DOMException !== 'undefined' && thrown instanceof DOMException) return true;
  return false;
}

// Chrome's stack repeats the message before the frames; the frames are enough.
function stripMessageLines(stack: string) {
  const lines = stack.split('\n');
  const firstFrame = lines.findIndex((line) => /^\s*at\s|@/.test(line));
  return firstFrame > 0 ? lines.slice(firstFrame).join('\n') : stack;
}

function report(issue: ClientIssue) {
  if (installed) collector.report(issue);
}

function reportThrown(kind: ClientLogKind, thrown: unknown, extraStack?: string | null) {
  const { message, stack } = describeThrown(thrown);
  if (!message || IGNORED_MESSAGE.test(message)) return;
  // An aborted request is somebody's decision, not a fault.
  if (isErrorLike(thrown) && thrown.name === 'AbortError') return;
  if (isLiveCameraPlayerTeardownError(message, stack)) return;
  const effectiveKind = kind !== 'bridge' && kind !== 'command' && isChunkLoadMessage(message) ? 'chunk_load' : kind;
  const combined = [stack, extraStack ? `Components:\n${extraStack}` : null].filter(Boolean).join('\n');
  report({ kind: effectiveKind, message, stack: combined || null });
}

/** From the root ErrorBoundary: the app was replaced by the error screen. */
export function reportClientRenderError(error: unknown, componentStack?: string | null) {
  reportThrown('render', error, componentStack);
}

export function reportClientIssue(issue: ClientIssue) {
  report(issue);
}

export function noteClientLogConnectionStatus(source: ClientLogSource, status: string) {
  if (installed) collector.noteConnectionStatus(source, status);
}

export function noteClientLogCommandFailure(failure: { domain: string; service: string; reason: string }) {
  if (installed) collector.noteCommandFailure(failure);
}

export function registerClientLogTransport(source: ClientLogSource, send: ClientLogTransport): () => void {
  return installed ? collector.registerTransport(source, send) : () => undefined;
}

/** The page on screen, e.g. from the shell's navigation; cleaned before use. */
export function setClientLogRoute(route: string | null) {
  collector.setRoute(route);
}

/**
 * Starts collecting: the queue of the last page life, and the window's
 * uncaught errors. Once per page; the returned function stops it (tests).
 */
export function installClientLogCollector(target: Window = window): () => void {
  if (installed) return () => undefined;
  installed = true;
  collector.restore();

  const onError = (event: ErrorEvent) => {
    if (event.error !== undefined && event.error !== null) {
      reportThrown('crash', event.error);
      return;
    }
    // Without the error object only the text and the place are known.
    const message = typeof event.message === 'string' ? event.message : '';
    if (!message || IGNORED_MESSAGE.test(message)) return;
    const stack = event.filename ? `    at ${event.filename}:${event.lineno}:${event.colno}` : null;
    if (isLiveCameraPlayerTeardownError(message.replace(/^Uncaught\s+/, ''), stack)) return;
    report({
      kind: isChunkLoadMessage(message) ? 'chunk_load' : 'crash',
      message,
      stack,
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => reportThrown('unhandled', event.reason);
  const onPageHide = () => collector.persist();
  const onVisibility = () => {
    // Hidden: the page may be frozen or closed next. Shown again: the
    // connection resynchronizes first, then whatever waits is sent.
    if (target.document.visibilityState === 'hidden') {
      collector.persist();
    } else {
      pageShownAt = Date.now();
      collector.flushSoon();
    }
  };

  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  target.addEventListener('pagehide', onPageHide);
  target.document.addEventListener('visibilitychange', onVisibility);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
    target.removeEventListener('pagehide', onPageHide);
    target.document.removeEventListener('visibilitychange', onVisibility);
    installed = false;
  };
}
