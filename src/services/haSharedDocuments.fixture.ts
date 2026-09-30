/**
 * An in-memory stand-in for the Casa UI integration's shared document store
 * (custom_components/casaui/shared_store.py), for tests: casaui/config/get and
 * casaui/config/set with the same compare-and-set, permission and answer
 * shapes. The fingerprint is not SHA-256, only as opaque and deterministic.
 */
import { SHARED_DOCUMENT_IDS, type SharedDocumentId } from './haSharedDocuments';

type StoredDocument = {
  value: Record<string, unknown> | null;
  revision: number;
  updatedAt: string | null;
};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  );
}

/** 64 hex characters derived from the canonical JSON (FNV-1a, eight lanes). */
export function fakeFingerprint(value: Record<string, unknown> | null) {
  if (value === null) return null;
  const text = JSON.stringify(canonical(value));
  let hex = '';
  for (let lane = 0; lane < 8; lane += 1) {
    let hash = 0x811c9dc5 ^ lane;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hex += hash.toString(16).padStart(8, '0');
  }
  return hex;
}

export type FakeSharedDocumentServer = ReturnType<typeof createFakeSharedDocumentServer>;

export function createFakeSharedDocumentServer(
  initial: Partial<Record<SharedDocumentId, Record<string, unknown> | null>> = {},
  options: { isAdmin?: boolean } = {},
) {
  const documents = new Map<SharedDocumentId, StoredDocument>(
    SHARED_DOCUMENT_IDS.map((id) => {
      const value = initial[id] ?? null;
      return [id, { value, revision: value ? 1 : 0, updatedAt: value ? '2026-09-30T08:00:00+00:00' : null }];
    }),
  );
  const state = { isAdmin: options.isAdmin ?? true, writes: 0, conflicts: 0 };
  /** Runs right before a write is compared: lets a test slip another device's write in. */
  let beforeNextWrite: { hook: () => void; document: SharedDocumentId | null } | null = null;

  const snapshot = (id: SharedDocumentId) => {
    const stored = documents.get(id)!;
    return {
      document: id,
      value: stored.value === null ? null : JSON.parse(JSON.stringify(stored.value)),
      revision: stored.revision,
      updated_at: stored.updatedAt,
      fingerprint: fakeFingerprint(stored.value),
    };
  };

  /** What another device (or an administrator elsewhere) stores directly. */
  const put = (id: SharedDocumentId, value: Record<string, unknown> | null) => {
    const stored = documents.get(id)!;
    documents.set(id, {
      value: value === null ? null : JSON.parse(JSON.stringify(value)),
      revision: stored.revision + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  /** Answers the two commands like the integration; null for anything else. */
  const handle = (message: Record<string, unknown>): unknown => {
    const id = message.document as SharedDocumentId;
    if (message.type === 'casaui/config/get') return snapshot(id);
    if (message.type !== 'casaui/config/set') return null;
    if (!state.isAdmin) {
      throw new Error('Unauthorized: only a Home Assistant administrator can change this shared document.');
    }
    const pending = beforeNextWrite;
    if (pending && (pending.document === null || pending.document === id)) {
      beforeNextWrite = null;
      pending.hook();
    }
    const current = snapshot(id);
    if (current.fingerprint !== message.expected_fingerprint) {
      state.conflicts += 1;
      return { status: 'conflict', ...current };
    }
    put(id, (message.value as Record<string, unknown> | null) ?? null);
    state.writes += 1;
    return { status: 'saved', ...snapshot(id) };
  };

  return {
    state,
    handle,
    put,
    snapshot,
    value: (id: SharedDocumentId) => documents.get(id)!.value,
    /** `hook` runs once, before the next write (of `document` only, when given). */
    beforeNextWrite(hook: () => void, document: SharedDocumentId | null = null) {
      beforeNextWrite = { hook, document };
    },
  };
}
