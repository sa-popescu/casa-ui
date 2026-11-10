import type { DashboardHaApiCaller } from './haDashboardConfigurationRepository';
import { HaSharedDocumentsClient } from './haSharedDocuments';
import { isRecord } from '../utils/values';

// What the Irrigation app, removed in November 2026, kept in this browser.
// A reset of the dashboard still clears it (dashboardResetClient.ts).
export const IRRIGATION_CONFIGURATION_CACHE_KEY = 'ha.dashboard.appgallery.irrigation.config.v1';
export const APP_CONFIGURATIONS_SCHEMA = 'casaui-app-configurations';
export const APP_CONFIGURATIONS_VERSION = 1;

export type SharedAppConfigurationsDocument = {
  schema: typeof APP_CONFIGURATIONS_SCHEMA;
  version: typeof APP_CONFIGURATIONS_VERSION;
  revision: number;
  updatedAt: string;
  updatedByUserId: string;
  apps: Record<string, unknown>;
};

export type AppConfigurationsLoadResult =
  | { status: 'found'; document: SharedAppConfigurationsDocument }
  | { status: 'empty' }
  | { status: 'offline' | 'unauthorized' | 'unsupported' }
  | { status: 'error'; reason?: string };

export type AppConfigurationSaveResult =
  | { status: 'saved'; document: SharedAppConfigurationsDocument }
  | { status: 'conflict'; current: SharedAppConfigurationsDocument | null }
  | { status: 'offline' | 'unauthorized' | 'unsupported' }
  | { status: 'error'; reason?: string };

type RepositoryOptions = {
  callApi: DashboardHaApiCaller;
  isConnected: () => boolean;
  canManage: () => boolean;
};

export function parseSharedAppConfigurationsDocument(value: unknown): SharedAppConfigurationsDocument | null {
  if (
    !isRecord(value) ||
    value.schema !== APP_CONFIGURATIONS_SCHEMA ||
    value.version !== APP_CONFIGURATIONS_VERSION ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    typeof value.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    typeof value.updatedByUserId !== 'string' ||
    !isRecord(value.apps)
  ) {
    return null;
  }

  return {
    schema: APP_CONFIGURATIONS_SCHEMA,
    version: APP_CONFIGURATIONS_VERSION,
    revision: Number(value.revision),
    updatedAt: value.updatedAt,
    updatedByUserId: value.updatedByUserId.trim(),
    apps: { ...value.apps },
  };
}

function parseStoredDocument(value: Record<string, unknown> | null): AppConfigurationsLoadResult {
  if (value === null) return { status: 'empty' };
  const document = parseSharedAppConfigurationsDocument(value);
  return document ? { status: 'found', document } : { status: 'error', reason: 'invalid_document' };
}

/** A load, with the fingerprint a compare-and-set write based on it has to name. */
type LoadedWithBase = {
  result: AppConfigurationsLoadResult;
  fingerprint: string | null;
};

/**
 * Every app's settings in one shared document, kept by the Casa UI
 * integration. A save is a compare-and-set on the document it was based on, so
 * two devices saving at once cannot both win: the later one gets a conflict
 * with the other's document, and each caller merges its own app's change into
 * it (homeAttentionSync, useTvConfiguration, automationRecordsStore...).
 * Without the integration every call answers `unsupported`.
 */
export class HaAppConfigurationsRepository {
  private readonly documents: HaSharedDocumentsClient;

  constructor(private readonly options: RepositoryOptions) {
    this.documents = new HaSharedDocumentsClient({
      callApi: (message, callOptions) => options.callApi(message, callOptions),
      isConnected: () => options.isConnected(),
    });
  }

  async load(): Promise<AppConfigurationsLoadResult> {
    return (await this.loadWithBase()).result;
  }

  private async loadWithBase(): Promise<LoadedWithBase> {
    const shared = await this.documents.read('app_configurations');
    if (shared.status !== 'ok') return { result: shared, fingerprint: null };
    return { result: parseStoredDocument(shared.snapshot.value), fingerprint: shared.snapshot.fingerprint };
  }

  async saveAppConfiguration(
    appId: string,
    configuration: unknown,
    expectedRevision: number | null,
    updatedByUserId: string,
  ): Promise<AppConfigurationSaveResult> {
    if (!this.options.isConnected()) return { status: 'offline' };
    if (!this.options.canManage()) return { status: 'unauthorized' };

    const loaded = await this.loadWithBase();
    const current = loaded.result;
    if (current.status === 'found') {
      if (expectedRevision === null || current.document.revision !== expectedRevision) {
        return { status: 'conflict', current: current.document };
      }
    } else if (current.status === 'empty') {
      if (expectedRevision !== null) return { status: 'conflict', current: null };
    } else {
      return current;
    }

    const document: SharedAppConfigurationsDocument = {
      schema: APP_CONFIGURATIONS_SCHEMA,
      version: APP_CONFIGURATIONS_VERSION,
      revision: expectedRevision === null ? 1 : expectedRevision + 1,
      updatedAt: new Date().toISOString(),
      updatedByUserId: updatedByUserId.trim(),
      apps: {
        ...(current.status === 'found' ? current.document.apps : {}),
        [appId]: configuration,
      },
    };

    // Stored only if nobody saved since the load above; otherwise the caller
    // gets their document and merges its change into it.
    const written = await this.documents.write('app_configurations', document, loaded.fingerprint);
    if (written.status !== 'saved' && written.status !== 'conflict') return written;
    const stored = parseStoredDocument(written.status === 'saved' ? written.snapshot.value : written.current.value);
    if (stored.status === 'error') return stored;
    if (written.status === 'conflict') {
      return { status: 'conflict', current: stored.status === 'found' ? stored.document : null };
    }
    return stored.status === 'found'
      ? { status: 'saved', document: stored.document }
      : { status: 'error', reason: 'write_not_confirmed' };
  }
}

export function createHaAppConfigurationsRepository(options: RepositoryOptions) {
  return new HaAppConfigurationsRepository(options);
}
