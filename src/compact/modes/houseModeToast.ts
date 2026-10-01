import type { TranslationKey } from '../../i18n/translations';
import type { HouseModesFailure } from '../../hooks/useHouseModes';
import type { HouseModeActivation } from '../../services/houseModes';
import type { ToastDraft } from '../shell/toastQueue';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

// A newer mode's toast takes the place of the previous one.
export const HOUSE_MODE_TOAST_GROUP = 'house-mode';
// Names listed in a failure toast; the rest is counted.
const LISTED_FAILURES = 3;

function failedNames(result: HouseModeActivation, resolveName: (entityId: string) => string, t: Translate) {
  const names = [...new Set(result.failures.map((failure) => (failure.entityId ? resolveName(failure.entityId) : failure.kind)))];
  const hidden = Math.max(0, result.failed - Math.min(names.length, LISTED_FAILURES));
  const listed = names.slice(0, LISTED_FAILURES).join(', ');
  if (!listed) return t('houseModes.toast.failedHint');
  return hidden > 0
    ? t('houseModes.toast.failedListMore', { names: listed, count: hidden })
    : t('houseModes.toast.failedList', { names: listed });
}

/** What a finished (or still running) activation says, as one toast. */
export function houseModeToastDraft(
  result: HouseModeActivation,
  name: string,
  resolveName: (entityId: string) => string,
  t: Translate,
): ToastDraft {
  const base = {
    dedupeKey: `${HOUSE_MODE_TOAST_GROUP}|${result.modeId}|${result.status}|${result.startedAt ?? ''}`,
    group: HOUSE_MODE_TOAST_GROUP,
  };
  switch (result.status) {
    case 'partial':
      return {
        ...base,
        tone: 'failure',
        title: t('houseModes.toast.partial', { name, count: result.failed }),
        message: failedNames(result, resolveName, t),
      };
    case 'failed':
      return {
        ...base,
        tone: 'failure',
        title: t('houseModes.toast.failed', { name }),
        message: failedNames(result, resolveName, t),
      };
    case 'running':
      return { ...base, tone: 'info', title: t('houseModes.toast.done', { name }), message: t('houseModes.toast.running') };
    default:
      return { ...base, tone: 'success', title: t('houseModes.toast.done', { name }) };
  }
}

const FAILURE_HINT_KEYS: Record<HouseModesFailure, TranslationKey> = {
  offline: 'houseModes.toast.offline',
  unsupported: 'houseModes.toast.unsupported',
  unauthorized: 'houseModes.toast.errorHint',
  not_found: 'houseModes.toast.notFound',
  error: 'houseModes.toast.errorHint',
};

/** The request itself failed: nothing ran, or nobody could tell. */
export function houseModeErrorToastDraft(
  modeId: string,
  name: string,
  reason: HouseModesFailure,
  t: Translate,
): ToastDraft {
  return {
    tone: 'failure',
    title: t('houseModes.toast.error', { name }),
    message: t(FAILURE_HINT_KEYS[reason]),
    dedupeKey: `${HOUSE_MODE_TOAST_GROUP}|${modeId}|error|${reason}`,
    group: HOUSE_MODE_TOAST_GROUP,
  };
}
