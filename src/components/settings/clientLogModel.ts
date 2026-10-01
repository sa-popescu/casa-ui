import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLIENT_LOG_LIST_TYPE,
  parseClientLogListing,
  type ClientLogEntry,
  type ClientLogListing,
} from '../../services/clientLogProtocol';
import { classifySharedDocumentFailure } from '../../services/haSharedDocuments';

export type ClientLogApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

export type ClientLogListingState =
  | { status: 'loading' }
  | { status: 'ready'; listing: ClientLogListing; refreshing: boolean }
  | { status: 'offline' | 'unsupported' | 'unauthorized' | 'error' };

/**
 * The reports the integration kept (casaui/client_log/list), read when the
 * view opens and again on request. An integration without the command is
 * "unsupported", which the view explains instead of showing an empty list.
 */
export function useClientLogListing({
  connected,
  callApi,
}: {
  connected: boolean;
  callApi?: ClientLogApiCaller;
}) {
  const [state, setState] = useState<ClientLogListingState>({ status: 'loading' });
  // Only the latest request may set the state.
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    try {
      const answer = await callApi({ type: CLIENT_LOG_LIST_TYPE }, { reportError: false, throwOnError: true });
      if (requestRef.current !== requestId) return;
      const listing = parseClientLogListing(answer);
      setState(listing ? { status: 'ready', listing, refreshing: false } : { status: 'error' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState({ status: classifySharedDocumentFailure(error, connected) });
    }
  }, [callApi, connected]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}

/**
 * One report as plain text for an issue or a message: the same facts as the
 * Home Assistant log line, in English like the log itself.
 */
export function formatClientLogEntry(entry: ClientLogEntry): string {
  const origin = entry.device ? `${entry.device} (${entry.userName ?? 'unknown user'})` : entry.userName ?? 'unknown user';
  const lines = [
    `${entry.receivedAt} ${entry.level} ${entry.kind} x${entry.count}`,
    `${origin} | ${entry.user_agent} | Casa UI ${entry.version} | ${entry.route}`,
    `first seen ${entry.first_seen}, last seen ${entry.last_seen}`,
    entry.message,
  ];
  if (entry.stack) lines.push(entry.stack.split('\n').map((line) => `    ${line.trim()}`).join('\n'));
  return lines.join('\n');
}

/**
 * Copies text, with the older selection copy as a fallback: the Clipboard
 * API can be refused inside the Home Assistant panel's iframe.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Falls back to the selection below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}
