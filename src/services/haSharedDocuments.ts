/**
 * Casa UI's shared documents through the Casa UI integration, written with
 * compare-and-set (custom_components/casaui/shared_config.py).
 *
 * `casaui/config/get` answers a document with a fingerprint of its content;
 * `casaui/config/set` stores a new one only if the document still has the
 * fingerprint the write was based on, and otherwise answers `conflict` with
 * the document as it is now. Two devices can therefore never both publish the
 * same revision: the later one gets the earlier one's document to merge with.
 *
 * An integration without these commands (older install, or no integration in
 * a development setup) keeps the documents in the frontend system data. The
 * repositories detect that on their first read and then use that old path.
 */

export const SHARED_DOCUMENT_GET_TYPE = 'casaui/config/get';
export const SHARED_DOCUMENT_SET_TYPE = 'casaui/config/set';
export const SHARED_DOCUMENT_IDS = ['shared_house', 'dashboard_revisions', 'app_configurations'] as const;
export type SharedDocumentId = (typeof SHARED_DOCUMENT_IDS)[number];
/** SHA-256 of the canonical JSON, as the integration computes it. Opaque here. */
export const SHARED_DOCUMENT_FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;
/** The integration refuses documents above 1 MiB; the bridge refuses them first. */
export const SHARED_DOCUMENT_MAX_CHARS = 1_048_576;

type ApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

export type SharedDocumentSnapshot = {
  document: SharedDocumentId;
  /** null while the house has no such document. */
  value: Record<string, unknown> | null;
  /** The integration's own write counter for the document. */
  revision: number;
  updatedAt: string | null;
  /** null exactly when value is null. */
  fingerprint: string | null;
};

export type SharedDocumentFailure =
  | { status: 'offline' | 'unauthorized' | 'unsupported' }
  | { status: 'error'; reason?: string };

export type SharedDocumentReadResult =
  | { status: 'ok'; snapshot: SharedDocumentSnapshot }
  /** The integration does not offer the commands: use the frontend system data. */
  | { status: 'fallback' }
  | SharedDocumentFailure;

export type SharedDocumentWriteResult =
  | { status: 'saved'; snapshot: SharedDocumentSnapshot }
  | { status: 'conflict'; current: SharedDocumentSnapshot }
  | SharedDocumentFailure;

export type SharedDocumentClearResult =
  | { status: 'cleared' }
  | { status: 'fallback' }
  | SharedDocumentFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isSharedDocumentId(value: unknown): value is SharedDocumentId {
  return typeof value === 'string' && (SHARED_DOCUMENT_IDS as readonly string[]).includes(value);
}

export function isSharedDocumentFingerprint(value: unknown): value is string {
  return typeof value === 'string' && SHARED_DOCUMENT_FINGERPRINT_PATTERN.test(value);
}

/** Reads an answer of casaui/config/get or casaui/config/set, trusting nothing. */
export function parseSharedDocumentSnapshot(
  value: unknown,
  document: SharedDocumentId,
): SharedDocumentSnapshot | null {
  if (!isRecord(value) || value.document !== document) return null;
  const raw = value.value;
  let content: Record<string, unknown> | null;
  if (raw === null) content = null;
  else if (isRecord(raw)) content = raw;
  else return null;
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0) return null;
  if (value.updated_at !== null && typeof value.updated_at !== 'string') return null;
  const fingerprint = value.fingerprint;
  if (content === null ? fingerprint !== null : !isSharedDocumentFingerprint(fingerprint)) return null;
  return {
    document,
    value: content,
    revision: Number(value.revision),
    updatedAt: value.updated_at as string | null,
    fingerprint: fingerprint as string | null,
  };
}

function failureMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return '';
}

function failureCode(error: unknown) {
  return isRecord(error) && typeof error.code === 'string' ? error.code : '';
}

/**
 * Home Assistant answers a command it does not know with `unknown_command`;
 * the direct connection keeps that code, the panel bridge only the message.
 * An older bridge refuses the type itself ("call-api message not allowed").
 */
export function classifySharedDocumentFailure(
  error: unknown,
  connected: boolean,
): SharedDocumentFailure['status'] {
  if (!connected) return 'offline';
  const code = failureCode(error);
  if (code === 'unknown_command' || code === 'not_supported') return 'unsupported';
  if (code === 'unauthorized') return 'unauthorized';
  const message = failureMessage(error).toLowerCase();
  if (/unauthor|forbidden|permission|\b401\b|\b403\b/.test(message)) return 'unauthorized';
  if (/unknown command|not found|unsupported|not supported|not allowed|non ammess/.test(message)) {
    return 'unsupported';
  }
  return 'error';
}

function failure(error: unknown, connected: boolean): SharedDocumentFailure {
  const status = classifySharedDocumentFailure(error, connected);
  return status === 'error' ? { status, reason: failureMessage(error) || undefined } : { status };
}

type Support = 'unknown' | 'available' | 'absent';

export class HaSharedDocumentsClient {
  private support: Support = 'unknown';

  constructor(
    private readonly options: {
      callApi: ApiCaller;
      isConnected: () => boolean;
    },
  ) {}

  /** Whether reads and writes go through the integration's compare-and-set. */
  get transport(): 'integration' | 'legacy' | 'unknown' {
    if (this.support === 'available') return 'integration';
    if (this.support === 'absent') return 'legacy';
    return 'unknown';
  }

  async read(document: SharedDocumentId): Promise<SharedDocumentReadResult> {
    if (this.support === 'absent') return { status: 'fallback' };
    if (!this.options.isConnected()) return { status: 'offline' };
    let response: unknown;
    try {
      response = await this.options.callApi(
        { type: SHARED_DOCUMENT_GET_TYPE, document },
        { reportError: false, throwOnError: true },
      );
    } catch (error) {
      const result = failure(error, this.options.isConnected());
      return result.status === 'unsupported' ? this.unsupported() : result;
    }
    const snapshot = parseSharedDocumentSnapshot(response, document);
    if (snapshot) {
      this.support = 'available';
      return { status: 'ok', snapshot };
    }
    // The integration always answers with the document. Anything else came
    // from something that is not it: a transport without the command.
    if (this.support === 'unknown') return this.unsupported();
    return { status: 'error', reason: 'invalid_response' };
  }

  async write(
    document: SharedDocumentId,
    value: Record<string, unknown> | null,
    expectedFingerprint: string | null,
  ): Promise<SharedDocumentWriteResult> {
    // Only after a read proved the integration there: a write never decides
    // the transport, so a half-known state cannot split one document in two.
    if (this.support !== 'available') return { status: 'unsupported' };
    if (!this.options.isConnected()) return { status: 'offline' };
    let response: unknown;
    try {
      response = await this.options.callApi(
        {
          type: SHARED_DOCUMENT_SET_TYPE,
          document,
          value,
          expected_fingerprint: expectedFingerprint,
        },
        { reportError: false, throwOnError: true },
      );
    } catch (error) {
      return failure(error, this.options.isConnected());
    }
    const snapshot = parseSharedDocumentSnapshot(response, document);
    const status = isRecord(response) ? response.status : undefined;
    if (!snapshot || (status !== 'saved' && status !== 'conflict')) {
      return { status: 'error', reason: 'invalid_response' };
    }
    return status === 'saved' ? { status: 'saved', snapshot } : { status: 'conflict', current: snapshot };
  }

  /**
   * Removes the document whatever it holds (the dashboard reset). A write in
   * between is a conflict, so the clear is tried again on what is there now.
   */
  async clear(document: SharedDocumentId, attempts = 3): Promise<SharedDocumentClearResult> {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const current = await this.read(document);
      if (current.status !== 'ok') return current;
      if (current.snapshot.value === null) return { status: 'cleared' };
      const written = await this.write(document, null, current.snapshot.fingerprint);
      if (written.status === 'saved') return { status: 'cleared' };
      if (written.status !== 'conflict') return written;
    }
    return { status: 'error', reason: 'clear_conflict' };
  }

  private unsupported(): SharedDocumentReadResult {
    if (this.support === 'available') return { status: 'unsupported' };
    this.support = 'absent';
    console.info('[CasaUI:shared-documents] the Casa UI integration has no shared document store; using the frontend system data');
    return { status: 'fallback' };
  }
}

export function createHaSharedDocumentsClient(options: { callApi: ApiCaller; isConnected: () => boolean }) {
  return new HaSharedDocumentsClient(options);
}
