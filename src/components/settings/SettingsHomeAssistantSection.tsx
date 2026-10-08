import { useState, type ComponentType } from 'react';
import {
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { HaConnectionStatus } from '../../hooks/useHaLiveConnection';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { validateHassUrl, type HassUrlErrorCode } from '../../services/haLive';
import { isPanelRuntime } from '../../services/runtimeMode';
import type { DashboardAppearance } from '../../theme/dashboardTheme';
import GlassToggle from '../ui/GlassToggle';

export type SettingsHomeAssistantSectionProps = {
  /** @deprecated The colours come from the theme tokens now. */
  appearance?: DashboardAppearance;
  haUrl: string;
  onUrlChange: (value: string) => void;
  haToken: string;
  onTokenChange: (value: string) => void;
  haRememberToken: boolean;
  onRememberTokenChange: (value: boolean) => void;
  haStatus: HaConnectionStatus;
  haError: string | null;
  haManagedByParent?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onStartOAuth: () => Promise<void>;
  isOAuthBusy: boolean;
};

// The reason an address was refused, worded for this page.
const URL_ERROR_KEYS: Record<HassUrlErrorCode, TranslationKey> = {
  required: 'settings.connection.urlRequired',
  incomplete: 'settings.connection.urlComplete',
  scheme: 'settings.connection.urlProtocol',
  credentials: 'settings.connection.urlCredentials',
  query: 'settings.connection.urlQuery',
  https_required: 'settings.connection.urlHttps',
};

type StatusTone = 'ok' | 'warn' | 'danger' | 'neutral';

// The connection status in words: a short label and one sentence.
const STATUS_COPY: Record<HaConnectionStatus, { label: TranslationKey; description: TranslationKey; tone: StatusTone }> = {
  connected: {
    label: 'settings.status.online',
    description: 'settings.connection.state.connected',
    tone: 'ok',
  },
  connecting: {
    label: 'settings.status.connecting',
    description: 'settings.connection.state.connecting',
    tone: 'warn',
  },
  reconnecting: {
    label: 'settings.status.reconnecting',
    description: 'settings.connection.state.reconnecting',
    tone: 'warn',
  },
  reauth_required: {
    label: 'settings.status.reauth',
    description: 'settings.connection.state.reauth',
    tone: 'danger',
  },
  error: {
    label: 'settings.status.error',
    description: 'settings.connection.state.error',
    tone: 'danger',
  },
  offline: {
    label: 'settings.status.offline',
    description: 'settings.connection.state.offline',
    tone: 'neutral',
  },
  disconnected: {
    label: 'settings.status.offline',
    description: 'settings.connection.state.disconnected',
    tone: 'neutral',
  },
  disconnected_by_user: {
    label: 'settings.status.disconnected',
    description: 'settings.connection.state.disconnected',
    tone: 'neutral',
  },
};

const STATUS_DOT: Record<StatusTone, string> = {
  ok: 'bg-[color:var(--ui-success)]',
  warn: 'bg-[color:var(--ui-warning)]',
  danger: 'bg-[color:var(--ui-danger)]',
  neutral: 'bg-[color:var(--ui-text-tertiary)]',
};

const settingsGroupClass = 'dashboard-content-surface overflow-hidden rounded-xl';
const settingsRowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left';
const settingsDividerClass = 'border-t border-[color:var(--ui-separator)]';
const settingsIconClass =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]';
const settingsTitleClass = 'text-sm font-medium text-[color:var(--ui-text-primary)]';
const settingsSubtitleClass =
  'mt-0.5 text-xs leading-snug text-[color:var(--ui-text-secondary)]';
const subtleTextClass = 'text-[color:var(--ui-text-secondary)]';
const errorTextClass = 'text-[color:var(--ui-danger)]';
const rowHoverClass =
  'transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent';

function renderSettingsIcon(Icon: ComponentType<{ size?: number; className?: string }>) {
  return (
    <span className={settingsIconClass}>
      <Icon size={16} />
    </span>
  );
}

export function SettingsHomeAssistantSection({
  haUrl,
  onUrlChange,
  haToken,
  onTokenChange,
  haRememberToken,
  onRememberTokenChange,
  haStatus,
  haError,
  haManagedByParent = false,
  onConnect,
  onDisconnect,
  onStartOAuth,
  isOAuthBusy,
}: SettingsHomeAssistantSectionProps) {
  const { locale, t } = useI18n();
  const [showToken, setShowToken] = useState(false);
  const [manualTokenDraft, setManualTokenDraft] = useState('');
  const [haActionError, setHaActionError] = useState<string | null>(null);

  const isConnecting = haStatus === 'connecting';
  const isConnected = haStatus === 'connected';
  const statusCopy = STATUS_COPY[haStatus] ?? STATUS_COPY.disconnected;
  const statusLabel = t(statusCopy.label);
  // The connection hook and the OAuth flow word their errors in the active
  // language already, so they are shown as they are, in every language.
  const haErrorMessage = haActionError ?? haError ?? '';

  const statusCard = (
    <div className={settingsGroupClass}>
      <div className={settingsRowClass} role="status">
        <span className={settingsIconClass}>
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[statusCopy.tone]}`} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={settingsTitleClass}>{statusLabel}</p>
          <p className={settingsSubtitleClass}>{t(statusCopy.description)}</p>
        </div>
      </div>
    </div>
  );

  // Inside Home Assistant the panel hands Casa UI the signed-in session, so
  // there is no address or token to show: only the status and a way to ask
  // the panel for a fresh connection.
  if (haManagedByParent) {
    return (
      <section className="max-w-2xl pb-6">
        {statusCard}
        <div className={`mt-4 ${settingsGroupClass}`}>
          <button
            type="button"
            onClick={onConnect}
            disabled={isConnecting}
            className={`${settingsRowClass} ${rowHoverClass}`}
          >
            {renderSettingsIcon(RefreshCw)}
            <span className="min-w-0 flex-1">
              <span className={settingsTitleClass}>
                {isConnecting ? t('settings.connection.connecting') : t('settings.connection.reconnect')}
              </span>
            </span>
          </button>
        </div>
        <p className={`mt-3 px-1 text-xs leading-5 ${subtleTextClass}`}>
          {t('settings.connection.panelNote')}
        </p>
        {haErrorMessage ? (
          <p className={`mt-2 px-1 text-xs leading-5 ${errorTextClass}`}>{haErrorMessage}</p>
        ) : null}
      </section>
    );
  }

  // Inside a frame Casa UI starts no sign-in and keeps no session, so the
  // button would do nothing: a pasted token is the one way to connect there.
  const canOfferOAuth = !isPanelRuntime();
  const isRememberedTokenStored =
    haRememberToken && haToken.trim().length > 0 && manualTokenDraft.length === 0;
  const haUrlValidation = haUrl.trim() ? validateHassUrl(haUrl, locale) : null;
  const canStartOAuth = haUrl.trim().length > 0;
  const canConnect = haUrl.trim().length > 0 && haToken.trim().length > 0;
  const validationError = haUrlValidation?.ok === false ? t(URL_ERROR_KEYS[haUrlValidation.code]) : '';

  const handleStartOAuth = async () => {
    setHaActionError(null);
    try {
      await onStartOAuth();
    } catch (error) {
      setHaActionError(
        error instanceof Error && error.message ? error.message : t('settings.connection.operationFailed'),
      );
    }
  };

  const handleClearToken = () => {
    setManualTokenDraft('');
    setShowToken(false);
    onTokenChange('');
    onRememberTokenChange(false);
  };

  return (
    <section className="max-w-2xl pb-6">
      {statusCard}

      <div className={`mt-4 ${settingsGroupClass}`}>
        <label className={settingsRowClass}>
          {renderSettingsIcon(Link2)}
          <div className="min-w-0 flex-1">
            <span className={settingsTitleClass}>URL</span>
            <input
              value={haUrl}
              onChange={(event) => onUrlChange(event.target.value)}
              placeholder="http://homeassistant.local:8123"
              className="mt-1 w-full bg-transparent text-sm text-[color:var(--ui-text-secondary)] outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
            />
            {haUrlValidation?.ok && haUrlValidation.warning ? (
              <span className="mt-1 block text-xs text-[color:var(--ui-warning)]">
                {t('settings.connection.localHttpWarning')}
              </span>
            ) : null}
            {haUrlValidation?.ok === false ? (
              <span className={`mt-1 block text-xs ${errorTextClass}`}>
                {validationError}
              </span>
            ) : null}
          </div>
        </label>

        <div className={settingsDividerClass} />

        <label className={settingsRowClass}>
          {renderSettingsIcon(KeyRound)}
          <div className="min-w-0 flex-1">
            <span className={settingsTitleClass}>Token</span>
            <input
              type={showToken ? 'text' : 'password'}
              value={isRememberedTokenStored ? '' : manualTokenDraft || haToken}
              onChange={(event) => {
                setManualTokenDraft(event.target.value);
                onTokenChange(event.target.value);
              }}
              placeholder={
                isRememberedTokenStored
                  ? t('settings.connection.tokenSavedPlaceholder')
                  : t('settings.connection.tokenPlaceholder')
              }
              className="mt-1 w-full bg-transparent text-sm text-[color:var(--ui-text-secondary)] outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
            />
          </div>
          {isRememberedTokenStored ? (
            <span className="rounded-full border border-[color:color-mix(in_srgb,var(--ui-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2 py-1 text-[11px] font-semibold text-[color:var(--ui-success)]">
              {t('dashboard.save.saved')}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowToken((current) => !current)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] transition-colors hover:text-[color:var(--ui-text-primary)]"
              aria-label={showToken ? t('settings.connection.hideToken') : t('settings.connection.showToken')}
            >
              {showToken ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          )}
        </label>

        <div className={settingsDividerClass} />

        <div className={settingsRowClass}>
          {renderSettingsIcon(Eye)}
          <div className="min-w-0 flex-1">
            <p className={settingsTitleClass}>{t('settings.connection.rememberToken')}</p>
            <p className={settingsSubtitleClass}>
              {t('settings.connection.rememberTokenDescription')}
            </p>
          </div>
          <GlassToggle
            checked={haRememberToken}
            onChange={onRememberTokenChange}
            label={t('settings.connection.rememberToken')}
          />
          <button
            type="button"
            onClick={handleClearToken}
            className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[color:var(--ui-text-secondary)] transition-colors hover:text-[color:var(--ui-text-primary)]"
          >
            {t('settings.connection.clear')}
          </button>
        </div>
      </div>

      <div className={`mt-4 ${settingsGroupClass}`}>
        {canOfferOAuth ? (
          <>
            <button
              type="button"
              onClick={handleStartOAuth}
              disabled={isOAuthBusy || !canStartOAuth}
              className={`${settingsRowClass} ${rowHoverClass}`}
            >
              {renderSettingsIcon(KeyRound)}
              <div className="min-w-0 flex-1">
                <p className={settingsTitleClass}>
                  {isOAuthBusy ? t('settings.connection.oauthBusy') : t('settings.connection.oauthLogin')}
                </p>
              </div>
              <ChevronRight size={16} className={subtleTextClass} />
            </button>

            <div className={settingsDividerClass} />
          </>
        ) : null}

        {isConnected ? (
          <button
            type="button"
            onClick={onDisconnect}
            className={`${settingsRowClass} ${rowHoverClass}`}
          >
            {renderSettingsIcon(RotateCcw)}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[color:var(--ui-danger)]">{t('settings.connection.disconnect')}</p>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnect}
            disabled={isConnecting || !canConnect}
            className={`${settingsRowClass} ${rowHoverClass}`}
          >
            {renderSettingsIcon(Link2)}
            <div className="min-w-0 flex-1">
              <p className={settingsTitleClass}>
                {isConnecting ? t('settings.connection.connecting') : t('settings.connection.connect')}
              </p>
            </div>
            <ChevronRight size={16} className={subtleTextClass} />
          </button>
        )}
      </div>

      {canOfferOAuth ? (
        <p className={`mt-3 px-1 text-xs leading-5 ${subtleTextClass}`}>
          {t('settings.connection.oauthRecommended')}
        </p>
      ) : null}

      {haToken.trim().length > 0 ? (
        <p className={`mt-2 px-1 text-xs leading-5 ${subtleTextClass}`}>
          {t('settings.connection.tokenSecurityNote')}
        </p>
      ) : null}

      {haErrorMessage ? (
        <p className={`mt-2 px-1 text-xs leading-5 ${errorTextClass}`}>{haErrorMessage}</p>
      ) : null}
    </section>
  );
}

export default SettingsHomeAssistantSection;
