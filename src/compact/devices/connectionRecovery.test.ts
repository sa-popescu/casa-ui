import { describe, expect, it, vi } from 'vitest';
import {
  markRecoveryNoted,
  pendingRecoveryNote,
  RECOVERY_NOTE_WINDOW_MS,
  RECOVERY_MAX_RELOADS,
  RECOVERY_RESUME_GRACE_MS,
  RECOVERY_STALE_MS,
  RECOVERY_USER_IDLE_MS,
  RECOVERY_WINDOW_MS,
  decideRecovery,
  noteRecoveryReload,
  parseRecoveryRecord,
  probeHomeAssistant,
  readRecoveryRecord,
  reloadWholeApp,
  type RecoveryInput,
} from './connectionRecovery';

const NOW = 10_000_000;

function input(patch: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    now: NOW,
    enabled: true,
    lastContactAt: NOW - RECOVERY_STALE_MS - 1,
    resumedAt: NOW - RECOVERY_RESUME_GRACE_MS - 1,
    lastInputAt: NOW - RECOVERY_USER_IDLE_MS - 1,
    reloads: [],
    ...patch,
  };
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, String(value)),
  };
}

describe('decideRecovery', () => {
  it('does nothing while Home Assistant answers', () => {
    expect(decideRecovery(input({ lastContactAt: NOW - 5_000 }))).toBe('ok');
  });

  it('does nothing when the owner turned it off', () => {
    expect(decideRecovery(input({ enabled: false }))).toBe('ok');
  });

  it('asks the server once the connection has been gone for two minutes', () => {
    expect(decideRecovery(input())).toBe('probe');
  });

  it('gives a page that just woke up time to reconnect by itself', () => {
    expect(decideRecovery(input({ resumedAt: NOW - 1_000 }))).toBe('wait');
  });

  it('never reloads under the finger of someone using the screen', () => {
    expect(decideRecovery(input({ lastInputAt: NOW - 5_000 }))).toBe('busy');
  });

  it('stops after a few reloads in half an hour, and tries again later', () => {
    const reloads = Array.from({ length: RECOVERY_MAX_RELOADS }, (_, index) => NOW - (index + 1) * 60_000);
    expect(decideRecovery(input({ reloads }))).toBe('limited');
    expect(decideRecovery(input({ reloads: reloads.map((at) => at - RECOVERY_WINDOW_MS) }))).toBe('probe');
  });
});

describe('the reload record', () => {
  it('keeps the reloads of the window and the last one with how long the page was offline', () => {
    const storage = memoryStorage();
    expect(noteRecoveryReload(NOW - RECOVERY_WINDOW_MS - 1, 1_000, storage)).toBe(true);
    expect(noteRecoveryReload(NOW, 180_000, storage)).toBe(true);
    const record = readRecoveryRecord(storage);
    expect(record.reloads).toEqual([NOW]);
    expect(record.last).toEqual({ at: NOW, reason: 'stale', offlineMs: 180_000, noted: false });
  });

  it('reads nothing from a damaged record', () => {
    expect(parseRecoveryRecord('{"reloads":"x","last":{"at":"y"}}')).toEqual({ reloads: [], last: null });
    expect(parseRecoveryRecord('not json')).toEqual({ reloads: [], last: null });
  });

  it('refuses to reload when nothing can be stored', () => {
    expect(noteRecoveryReload(NOW, 0, null)).toBe(false);
  });
});

describe('probeHomeAssistant', () => {
  it('counts only a successful answer from the server', async () => {
    const ok = vi.fn().mockResolvedValue({ ok: true });
    expect(await probeHomeAssistant(ok as unknown as typeof fetch)).toBe(true);
    const [url, init] = ok.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/^\/casaui_static\/index\.html\?recovery=\d+$/);
    expect(init.cache).toBe('no-store');

    const tunnelDown = vi.fn().mockResolvedValue({ ok: false, status: 530 });
    expect(await probeHomeAssistant(tunnelDown as unknown as typeof fetch)).toBe(false);
    const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await probeHomeAssistant(offline as unknown as typeof fetch)).toBe(false);
  });
});

describe('reloadWholeApp', () => {
  it('reloads the Home Assistant page around the panel', () => {
    const topReload = vi.fn();
    const ownReload = vi.fn();
    const top = { location: { reload: topReload } };
    const view = { top, location: { reload: ownReload } } as unknown as Window;
    reloadWholeApp(view);
    expect(topReload).toHaveBeenCalledTimes(1);
    expect(ownReload).not.toHaveBeenCalled();
  });

  it('reloads its own page when it is the top one or cannot reach the parent', () => {
    const ownReload = vi.fn();
    const alone = { location: { reload: ownReload } } as unknown as Window & { top: Window };
    (alone as { top: unknown }).top = alone;
    reloadWholeApp(alone);
    expect(ownReload).toHaveBeenCalledTimes(1);

    const foreignReload = vi.fn();
    const foreign = {
      get top(): Window {
        throw new DOMException('Blocked a frame', 'SecurityError');
      },
      location: { reload: foreignReload },
    } as unknown as Window;
    reloadWholeApp(foreign);
    expect(foreignReload).toHaveBeenCalledTimes(1);
  });
});

describe('the note of a recovery', () => {
  function memoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => void values.delete(key),
      setItem: (key, value) => void values.set(key, value),
    };
  }

  it('is due once, right after the reload, with the seconds the page was away', () => {
    const storage = memoryStorage();
    const at = 1_000_000_000;
    noteRecoveryReload(at, 125_400, storage);

    expect(pendingRecoveryNote(at + 4_000, storage)).toBe(125);
    markRecoveryNoted(storage);
    expect(pendingRecoveryNote(at + 5_000, storage)).toBeNull();
  });

  it('is not due long after the reload, or with nothing stored', () => {
    const storage = memoryStorage();
    expect(pendingRecoveryNote(1_000, storage)).toBeNull();
    noteRecoveryReload(1_000, 60_000, storage);
    expect(pendingRecoveryNote(1_000 + RECOVERY_NOTE_WINDOW_MS + 1, storage)).toBeNull();
  });

  it('is due again for the next reload', () => {
    const storage = memoryStorage();
    noteRecoveryReload(1_000, 60_000, storage);
    markRecoveryNoted(storage);
    noteRecoveryReload(9_000, 30_000, storage);
    expect(pendingRecoveryNote(10_000, storage)).toBe(30);
  });
});
