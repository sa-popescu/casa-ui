import { useEffect, useRef, useState } from 'react';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { parseTvSessionAnswer, tvSessionId, type TvUnavailableReason } from './tvModel';

/**
 * The page's session with Casa UI's TV relay in Home Assistant. It is asked
 * for over the websocket (casaui/tv/session), kept in memory only, renewed
 * well before it expires, and replaced when the relay no longer knows it: a
 * Home Assistant restart forgets every session.
 */

export const TV_SESSION_COMMAND = 'casaui/tv/session';
// Renewed once less than this is left, so a session in use never lapses.
export const TV_SESSION_RENEW_MARGIN_MS = 6 * 3_600_000;
// How often an open page checks whether its session is due for renewal.
const TV_SESSION_CHECK_MS = 30 * 60_000;

// `mediaPrefix`: for the clear HLS streams only (see TvSessionAnswer).
export type TvRelaySession = { prefix: string; mediaPrefix?: string; expiresAt: number };

export type TvRelayState =
  | { status: 'available'; session: TvRelaySession }
  | { status: TvUnavailableReason }
  // Home Assistant is not connected, so no session can be asked for.
  | { status: 'offline' }
  // Home Assistant answered something else: an older Casa UI integration, or
  // a panel bridge that does not pass the command yet.
  | { status: 'error' };

export type TvRelay = {
  /**
   * A usable session: the one held while it has time left, else a renewed or
   * new one. `fresh` skips the held one, after the relay refused it; asking
   * with an id the relay no longer knows returns a new session.
   */
  session(options?: { fresh?: boolean }): Promise<TvRelayState>;
};

type RelayOptions = {
  callApi: () => DashboardHaApiCaller;
  isConnected: () => boolean;
  now?: () => number;
};

export function createTvRelay({ callApi, isConnected, now = Date.now }: RelayOptions): TvRelay {
  let current: TvRelaySession | null = null;
  let pending: Promise<TvRelayState> | null = null;

  const ask = async (renew: string | null): Promise<TvRelayState> => {
    if (!isConnected()) return { status: 'offline' };
    let payload: unknown;
    try {
      payload = await callApi()(
        renew ? { type: TV_SESSION_COMMAND, session: renew } : { type: TV_SESSION_COMMAND },
        { reportError: false, throwOnError: true },
      );
    } catch {
      return { status: isConnected() ? 'error' : 'offline' };
    }
    const answer = parseTvSessionAnswer(payload);
    if (!answer) return { status: 'error' };
    if (answer.available === false) {
      current = null;
      return { status: answer.reason };
    }
    current = { prefix: answer.prefix, expiresAt: answer.expiresAt };
    if (answer.mediaPrefix) current.mediaPrefix = answer.mediaPrefix;
    return { status: 'available', session: current };
  };

  return {
    session({ fresh = false } = {}) {
      if (!fresh && !pending && current && current.expiresAt - now() > TV_SESSION_RENEW_MARGIN_MS) {
        return Promise.resolve({ status: 'available', session: current });
      }
      // Requests arriving together share one question to Home Assistant.
      pending ??= ask(current ? tvSessionId(current.prefix) : null).finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}

/**
 * One relay for as long as the TV page is open, following the latest
 * connection state and API caller, and renewing its session while the page
 * stays open.
 */
export function useTvRelay({ connected, callApi }: { connected: boolean; callApi: DashboardHaApiCaller }) {
  const latestRef = useRef({ connected, callApi });
  latestRef.current = { connected, callApi };
  const [relay] = useState(() =>
    createTvRelay({
      callApi: () => latestRef.current.callApi,
      isConnected: () => latestRef.current.connected,
    }),
  );

  useEffect(() => {
    if (!connected) return undefined;
    const interval = window.setInterval(() => void relay.session(), TV_SESSION_CHECK_MS);
    return () => window.clearInterval(interval);
  }, [connected, relay]);

  return relay;
}
