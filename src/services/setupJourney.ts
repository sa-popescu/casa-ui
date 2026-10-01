import { loadHaLiveConfig, HASS_TOKENS_KEY } from './haLive';
import { REAL_DASHBOARD_LAYOUT_STORAGE_KEY } from './dashboardRuntime';
import { safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';

export const SETUP_JOURNEY_STORAGE_KEY = 'ha.dashboard.setupJourney.v2';
export const SETUP_JOURNEY_VERSION = 2;

export type SetupPhase =
  | 'welcome'
  | 'discover'
  | 'detected'
  | 'server'
  | 'authorize'
  | 'scan'
  | 'existing'
  | 'compose'
  | 'organize'
  | 'complete'
  | 'done';

export type SetupConnectionMethod = 'direct' | 'panel';

export type SetupScanSummary = {
  entities: number;
  devices: number;
  areas: number;
  unavailable: number;
  domains: Record<string, number>;
  groups?: Record<string, number>;
  userName?: string;
  canManageHa: boolean;
};

export type SetupExistingConfigurationSummary = {
  revision: number;
  updatedAt: string;
  sections: number;
  widgets: number;
};

export type SetupJourney = {
  version: typeof SETUP_JOURNEY_VERSION;
  phase: SetupPhase;
  hassUrl?: string;
  connectionMethod?: SetupConnectionMethod;
  summary?: SetupScanSummary;
  existingConfiguration?: SetupExistingConfigurationSummary;
  updatedAt: number;
};

function createJourney(phase: SetupPhase): SetupJourney {
  return {
    version: SETUP_JOURNEY_VERSION,
    phase,
    updatedAt: Date.now(),
  };
}

function isSetupPhase(value: unknown): value is SetupPhase {
  return [
    'welcome',
    'discover',
    'detected',
    'server',
    'authorize',
    'scan',
    'existing',
    'compose',
    'organize',
    'complete',
    'done',
  ].includes(String(value));
}

function parseExistingConfigurationSummary(value: unknown): SetupExistingConfigurationSummary | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Partial<SetupExistingConfigurationSummary>;
  if (
    !Number.isSafeInteger(candidate.revision) ||
    Number(candidate.revision) < 1 ||
    typeof candidate.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(candidate.updatedAt)) ||
    !Number.isSafeInteger(candidate.sections) ||
    Number(candidate.sections) < 0 ||
    !Number.isSafeInteger(candidate.widgets) ||
    Number(candidate.widgets) < 0
  ) {
    return undefined;
  }
  return {
    revision: Number(candidate.revision),
    updatedAt: candidate.updatedAt,
    sections: Number(candidate.sections),
    widgets: Number(candidate.widgets),
  };
}

function parseStoredJourney(raw: string | null): SetupJourney | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SetupJourney>;
    if (parsed.version !== SETUP_JOURNEY_VERSION || !isSetupPhase(parsed.phase)) {
      return null;
    }
    // Journeys stored before Demo mode was removed still carry a `mode` field.
    // Any value but 'real' means setup never reached a Home Assistant, so the
    // stored journey is discarded and the first run starts again.
    const storedMode = (parsed as { mode?: unknown }).mode;
    if (storedMode !== undefined && storedMode !== null && storedMode !== 'real') {
      return null;
    }
    const existingConfiguration = parseExistingConfigurationSummary(parsed.existingConfiguration);
    const phase = parsed.phase === 'existing' && !existingConfiguration ? 'scan' : parsed.phase;
    return {
      version: SETUP_JOURNEY_VERSION,
      phase,
      hassUrl: typeof parsed.hassUrl === 'string' ? parsed.hassUrl : undefined,
      connectionMethod:
        parsed.connectionMethod === 'direct' || parsed.connectionMethod === 'panel'
          ? parsed.connectionMethod
          : undefined,
      summary: parsed.summary,
      existingConfiguration,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

// True when this browser already ran a previous version of the dashboard, so the
// first-run flow must not be shown again.
function hasLegacyInstallation(storage: Storage, options?: { embedded?: boolean }) {
  if (safeGetItem(storage, REAL_DASHBOARD_LAYOUT_STORAGE_KEY)) {
    return true;
  }
  if (options?.embedded) {
    return false;
  }
  if (safeGetItem(storage, HASS_TOKENS_KEY)) {
    return true;
  }
  return loadHaLiveConfig().token.trim().length > 0;
}

export function readSetupJourney(
  storage?: Storage,
  options?: { embedded?: boolean },
): SetupJourney {
  if (!storage) return createJourney('welcome');
  const stored = parseStoredJourney(safeGetItem(storage, SETUP_JOURNEY_STORAGE_KEY));
  if (stored) {
    // `detected` was written by the first panel beta before the welcome step
    // was made mandatory. Bring that incomplete first run back to the start.
    if (stored.phase === 'detected') {
      const migrated = createJourney('welcome');
      safeSetItem(storage, SETUP_JOURNEY_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
    if (options?.embedded && !stored.connectionMethod) {
      const migrated = {
        ...stored,
        connectionMethod: 'panel' as const,
        updatedAt: Date.now(),
      };
      safeSetItem(storage, SETUP_JOURNEY_STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
    return stored;
  }

  // Existing installations must not be forced through a new first-run flow.
  if (hasLegacyInstallation(storage, options)) {
    const migrated = {
      ...createJourney('done'),
      connectionMethod: options?.embedded ? ('panel' as const) : ('direct' as const),
    };
    safeSetItem(storage, SETUP_JOURNEY_STORAGE_KEY, JSON.stringify(migrated));
    return migrated;
  }
  return createJourney('welcome');
}

export function saveSetupJourney(
  journey: Omit<SetupJourney, 'version' | 'updatedAt'> & Partial<Pick<SetupJourney, 'version' | 'updatedAt'>>,
  storage?: Storage,
) {
  const normalized: SetupJourney = {
    ...journey,
    version: SETUP_JOURNEY_VERSION,
    updatedAt: Date.now(),
  };
  safeSetItem(storage, SETUP_JOURNEY_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function resetSetupJourney(storage?: Storage) {
  safeRemoveItem(storage, SETUP_JOURNEY_STORAGE_KEY);
  return createJourney('welcome');
}
