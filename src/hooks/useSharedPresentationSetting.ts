import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSafeStorage } from '../services/safeStorage';
import {
  decideSharedSetting,
  readAdoptionMarker,
  writeAdoptionMarker,
  type SharedSettingPublishResult,
} from '../services/sharedPresentationSettings';

type UseSharedPresentationSettingOptions<T> = {
  /**
   * The house value from Home Assistant's shared configuration. `null` means it
   * is not reachable right now (offline, loading, or no house document yet);
   * `undefined` means the page was not given one at all.
   */
  shared: T | null | undefined;
  /** Whether this user may write the house configuration. */
  canPublish: boolean;
  /**
   * Writes `next` to the house configuration. `base` is the value `next` was
   * edited from, so the caller can send only what actually changed.
   */
  publish?: (next: T, base: T) => Promise<SharedSettingPublishResult>;
  readBrowser: () => T;
  writeBrowser: (value: T) => void;
  isEmpty: (value: T) => boolean;
  isEqual: (left: T, right: T) => boolean;
  adoptionMarkerKey: string;
  /** Coalesces quick successive edits, such as ticking several sensors, into one write. */
  debounceMs?: number;
  onPublishFailed?: (code: string | undefined) => void;
};

type PendingDraft<T> = { value: T; base: T };

const DEFAULT_DEBOUNCE_MS = 600;

/**
 * One house setting shown and edited by a page, with Home Assistant as the
 * authority and the browser as a mirror and offline fallback.
 *
 * Edits show immediately and are published after a short pause. A failed write
 * drops the local edit, so the page never keeps showing something the house
 * did not accept, and `onPublishFailed` lets the page say so.
 */
export function useSharedPresentationSetting<T>(options: UseSharedPresentationSettingOptions<T>) {
  const { shared, canPublish, adoptionMarkerKey, debounceMs = DEFAULT_DEBOUNCE_MS } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [browserValue, setBrowserValue] = useState<T>(() => options.readBrowser());
  const [adopted, setAdopted] = useState(() => readAdoptionMarker(getSafeStorage(), adoptionMarkerKey));
  const [draft, setDraft] = useState<PendingDraft<T> | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const draftRef = useRef<PendingDraft<T> | null>(null);
  const browserValueRef = useRef(browserValue);
  browserValueRef.current = browserValue;
  const sharedValue = shared ?? null;
  const sharedValueRef = useRef(sharedValue);
  sharedValueRef.current = sharedValue;
  const publishTimerRef = useRef<number | null>(null);
  const migrationStartedRef = useRef(false);
  const hasPublisher = typeof options.publish === 'function';

  const decision = useMemo(
    () => decideSharedSetting({
      shared: sharedValue,
      browser: browserValue,
      isEmpty: optionsRef.current.isEmpty,
      adopted,
      canPublish: canPublish && hasPublisher,
    }),
    [adopted, browserValue, canPublish, hasPublisher, sharedValue],
  );

  // While the browser copy is being published it stays on screen, so the page
  // does not flash the empty house value first.
  const settledValue = decision.kind === 'migrate'
    ? browserValue
    : sharedValue ?? browserValue;
  const value = draft?.value ?? settledValue;
  const valueRef = useRef(value);
  valueRef.current = value;

  const markAdopted = useCallback(() => {
    writeAdoptionMarker(getSafeStorage(), adoptionMarkerKey);
    setAdopted(true);
  }, [adoptionMarkerKey]);

  const runPublish = useCallback(async (next: T, base: T): Promise<SharedSettingPublishResult> => {
    const publish = optionsRef.current.publish;
    if (!publish) return { ok: false, code: 'server_unauthorized' };
    setIsPublishing(true);
    try {
      return await publish(next, base);
    } catch (error) {
      console.error('[DomusUI:shared-setting] publish failed', error);
      return { ok: false, code: 'server_unavailable' };
    } finally {
      setIsPublishing(false);
    }
  }, []);

  const flushDraft = useCallback(async () => {
    publishTimerRef.current = null;
    const pending = draftRef.current;
    if (!pending) return;
    const result = await runPublish(pending.value, pending.base);
    // A newer edit arrived while this one was in flight. It carries this edit
    // too and publishes on its own timer, so it decides what stays on screen.
    if (draftRef.current !== pending) return;
    draftRef.current = null;
    setDraft(null);
    if (!result.ok) optionsRef.current.onPublishFailed?.(result.code);
  }, [runPublish]);

  // Mirror the house value into the browser, which is what this device shows
  // the next time Home Assistant is out of reach.
  useEffect(() => {
    if (decision.kind !== 'shared' || !decision.adopt) return;
    const { isEqual, writeBrowser } = optionsRef.current;
    if (!isEqual(browserValueRef.current, decision.value)) {
      writeBrowser(decision.value);
      setBrowserValue(decision.value);
    }
    if (!adopted) markAdopted();
  }, [adopted, decision, markAdopted]);

  // Publish this browser's copy once when the house has none yet.
  useEffect(() => {
    if (decision.kind !== 'migrate' || migrationStartedRef.current || sharedValue === null) return;
    migrationStartedRef.current = true;
    void runPublish(decision.value, sharedValue).then((result) => {
      // On success the house value arrives through `shared`, and the mirror
      // effect above adopts it; marking here could adopt the old empty value.
      if (result.ok) return;
      // Nothing the user did failed here, so there is no message to show. The
      // browser copy stays on this device and the next session tries again.
      console.warn('[DomusUI:shared-setting] migration not published', { code: result.code });
    });
  }, [decision, runPublish, sharedValue]);

  // Leaving the page must not lose an edit still waiting for its pause.
  useEffect(() => () => {
    if (publishTimerRef.current === null) return;
    window.clearTimeout(publishTimerRef.current);
    void flushDraft();
  }, [flushDraft]);

  const update = useCallback((updater: (current: T) => T) => {
    const { isEqual, writeBrowser, onPublishFailed } = optionsRef.current;
    const current = valueRef.current;
    const next = updater(current);
    if (next === current || isEqual(next, current)) return;

    if (sharedValueRef.current === null) {
      // No house configuration to write to: the browser keeps the choice, as
      // it always did, and it is published once the house is reachable.
      writeBrowser(next);
      browserValueRef.current = next;
      valueRef.current = next;
      setBrowserValue(next);
      return;
    }
    if (!optionsRef.current.publish) {
      onPublishFailed?.('server_unauthorized');
      return;
    }

    const pending: PendingDraft<T> = { value: next, base: draftRef.current?.base ?? current };
    draftRef.current = pending;
    valueRef.current = next;
    setDraft(pending);
    if (publishTimerRef.current !== null) window.clearTimeout(publishTimerRef.current);
    publishTimerRef.current = window.setTimeout(() => {
      void flushDraft();
    }, Math.max(0, debounceMs));
  }, [debounceMs, flushDraft]);

  return {
    value,
    update,
    /** True once the value shown comes from the house configuration. */
    isShared: sharedValue !== null,
    isPublishing: isPublishing || draft !== null,
  };
}
