// The types the parts of the direct connection hook hand each other.
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import type { useI18n } from '../../i18n/I18nProvider';
import type { HaConnectionStatus } from '../../services/haConnectionState';

export type LiveTranslate = ReturnType<typeof useI18n>['t'];
export type LiveConnectionRef = RefObject<Connection | null>;
export type LiveStatusRef = RefObject<HaConnectionStatus>;
export type SetLiveError = Dispatch<SetStateAction<string | null>>;
