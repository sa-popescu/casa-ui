// The requests the scan sends to Home Assistant. Each one is given a few
// seconds: a request that fails or takes longer counts as no answer (null),
// and each caller reads that as it needs to.
import { parseSharedHouseConfiguration } from '../../../services/dashboardConfigurationRepository';
import { createHaSharedDocumentsClient } from '../../../services/haSharedDocuments';
import type { SharedConfigurationProbeResult } from './setupScanModel';

const SETUP_REQUEST_TIMEOUT_MS = 6000;

export function settleSetupRequest<T>(request: Promise<T | null>, timeoutMs = SETUP_REQUEST_TIMEOUT_MS) {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(value);
    };
    const timeoutId = window.setTimeout(() => finish(null), timeoutMs);
    void request.then(finish).catch(() => finish(null));
  });
}

export async function probeSharedHouseConfiguration(
  callApi: <T = unknown>(
    message: Record<string, unknown>,
    options?: { reportError?: boolean; throwOnError?: boolean },
  ) => Promise<T | null>,
): Promise<SharedConfigurationProbeResult> {
  // The Casa UI integration keeps the layout; without it there is nothing to
  // set up on (the frontend system data is no longer read).
  const shared = await settleSetupRequest(
    createHaSharedDocumentsClient({
      callApi: (message, options) => callApi<unknown>(message, options),
      isConnected: () => true,
    }).read('shared_house'),
  );
  if (shared?.status === 'ok') {
    if (shared.snapshot.value === null) return { status: 'empty' };
    const document = parseSharedHouseConfiguration(shared.snapshot.value);
    return document ? { status: 'found', document } : { status: 'invalid' };
  }
  if (shared?.status === 'unsupported') return { status: 'integration_missing' };
  return { status: 'unavailable' };
}
