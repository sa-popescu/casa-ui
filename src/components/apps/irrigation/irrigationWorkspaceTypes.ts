// The shapes the Irrigation workspace passes around: a stored zone, the
// configuration that holds them, a zone's program while it is being edited,
// and the callers the page is given for Home Assistant.

import type { LucideIcon } from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';
import type { TranslationParameters } from '../../../i18n/I18nProvider';
import type { HaRestCaller, HaServiceCaller } from '../../dashboard/mainboard/useAdminGuards';
import type { NotificationType } from '../../../context/NotificationProvider';
import type { IrrigationConfigurationModel, IrrigationEntityState } from './irrigationConfigurationModel';
import type { IrrigationConsumptionPoint } from './irrigationConsumptionModel';

export type IrrigationTranslate = (key: TranslationKey, parameters?: TranslationParameters) => string;

export type IrrigationStates = Record<string, IrrigationEntityState>;

/** A zone as it is stored, after normalizeIrrigationZone. */
export type IrrigationZone = {
  id: string;
  name: string;
  detail: string;
  progress: number;
  status: string;
  enabled: boolean;
  iconKey: string;
  entityId: string;
  soilMoistureEntityId: string;
  manualDurationMin: number;
  days: string[];
  startTimes: string[];
  baseDuration: number;
};

export type IrrigationConfig = Omit<IrrigationConfigurationModel, 'zones'> & {
  zones: IrrigationZone[];
};

/** A zone's weekly program, as the program dialog edits it. */
export type IrrigationZoneProgram = {
  id: string;
  name: string;
  entityId: string;
  enabled: boolean;
  days: string[];
  startTimes: string[];
  baseDuration: number;
};

/** A stored zone with what Home Assistant and a manual run say about it now. */
export type IrrigationZoneView = IrrigationZone & {
  icon: LucideIcon;
  maximumManualDurationMin: number;
  manualRemainingSeconds: number;
  isManualActive: boolean;
  isCommandPending: boolean;
};

export type IrrigationManualSession = { startedAt: number; endAt: number };

export type IrrigationConfigurationStatus =
  | 'loading'
  | 'ready'
  | 'saving'
  | 'saved'
  | 'offline'
  | 'unsupported'
  | 'error'
  | 'conflict'
  | 'unauthorized';

export type IrrigationConsumptionHistory = {
  status: 'loading' | 'available' | 'empty' | 'insufficient' | 'error' | 'offline';
  points: IrrigationConsumptionPoint[];
  isRefreshing: boolean;
  isStale: boolean;
  updatedAt: number | null;
};

export type IrrigationApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

export type IrrigationNotify = (type: NotificationType, message: string) => unknown;

/**
 * The water history read with the pasted token, for when the connection does
 * not answer. It lives in the page file (src/pages/AppGallery.jsx), the one
 * place the token contract lets send that header, and is handed down from it.
 * Null, at once, when there is no address or no token to read with.
 */
export type IrrigationHistoryFallback = (request: {
  haUrl: string;
  haToken: string;
  entityId: string;
  startTime: Date;
  endTime: Date;
}) => Promise<unknown> | null;

export type IrrigationWorkspaceProps = {
  canConfigureApps?: boolean;
  currentUserId?: string | null;
  haConnected?: boolean;
  haStates?: IrrigationStates;
  haEntityIds?: string[];
  haUrl?: string;
  haToken?: string;
  onCallService?: HaServiceCaller;
  onCallApi?: IrrigationApiCaller;
  onCallRest?: HaRestCaller;
  onNotify?: IrrigationNotify;
  navigationRoute?: string;
  onNavigate?: (path: string) => void;
  fetchHistoryFallback?: IrrigationHistoryFallback;
};
