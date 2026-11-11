// The shapes the parts of the panel bridge connection hook hand to each other.
import type { RefObject } from 'react';
import type { useI18n } from '../../i18n/I18nProvider';
import type { HaConnectionStatus } from '../useHaLiveConnection';

/** Posts a message to the page around the frame; false when there is none. */
export type PostToParent = (payload: Record<string, unknown>) => boolean;

/** The current translate function, read at the moment a message is needed. */
export type BridgeTranslateRef = RefObject<ReturnType<typeof useI18n>['t']>;

/** The connection status as it is now, not as it was at the last render. */
export type BridgeStatusRef = RefObject<HaConnectionStatus>;
