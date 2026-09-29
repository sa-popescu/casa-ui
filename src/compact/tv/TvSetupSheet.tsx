import { useEffect, useId, useState, type FormEvent } from 'react';
import { Tv } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { cspAllowsConnect, DEFAULT_TV_BASE_URL, isValidTvToken, normalizeTvBaseUrl, type TvConfig } from './tvModel';
import type { TvSaveOutcome } from './useTvConfiguration';

type TvSetupSheetProps = {
  open: boolean;
  config: TvConfig | null;
  onClose: () => void;
  onSave: (baseUrl: string, token: string | null) => Promise<TvSaveOutcome>;
};

const OUTCOME_MESSAGES: Record<Exclude<TvSaveOutcome, 'saved'>, TranslationKey> = {
  conflict: 'compact.tv.setup.conflict',
  unauthorized: 'compact.tv.setup.adminOnly',
  offline: 'compact.tv.setup.offline',
  error: 'compact.tv.setup.failed',
};

// The policy the page runs under, to warn before saving an address it may not fetch.
function pagePolicy() {
  return document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null;
}

/**
 * "Set up TV": the service address and its token, entered once by an
 * administrator for the whole household. A saved token is never shown again,
 * not even masked to its length; it can only be replaced.
 */
export function TvSetupSheet({ open, config, onClose, onSave }: TvSetupSheetProps) {
  const { t } = useI18n();
  const addressId = useId();
  const tokenId = useId();
  const [address, setAddress] = useState(config?.baseUrl ?? DEFAULT_TV_BASE_URL);
  const [token, setToken] = useState('');
  const [changingToken, setChangingToken] = useState(!config);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<TranslationKey | null>(null);

  // Every opening starts from what is saved, with the token field empty.
  useEffect(() => {
    if (!open) return;
    setAddress(config?.baseUrl ?? DEFAULT_TV_BASE_URL);
    setToken('');
    setChangingToken(!config);
    setMessage(null);
    // Only on opening (not on `config`): a background refresh must not wipe
    // what is being typed.
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const baseUrl = normalizeTvBaseUrl(address);
    if (!baseUrl) {
      setMessage('compact.tv.setup.invalidAddress');
      return;
    }
    if (!cspAllowsConnect(pagePolicy(), baseUrl, window.location.origin)) {
      setMessage('compact.tv.setup.blockedAddress');
      return;
    }
    const nextToken = changingToken ? token.trim() : null;
    if (nextToken !== null && !isValidTvToken(nextToken)) {
      setMessage('compact.tv.setup.tokenRequired');
      return;
    }
    setSaving(true);
    setMessage(null);
    const outcome = await onSave(baseUrl, nextToken);
    setSaving(false);
    if (outcome === 'saved') {
      setToken('');
      onClose();
      return;
    }
    setMessage(OUTCOME_MESSAGES[outcome]);
  };

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={t('compact.tv.setup.title')}
      subtitle={t('compact.tv.setup.subtitle')}
      icon={Tv}
      tone="media"
      closeLabel={t('compact.nav.close')}
    >
      <form className="cx-tv-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="cx-tv-form__field">
          <label htmlFor={addressId}>{t('compact.tv.setup.address')}</label>
          <input
            id={addressId}
            type="url"
            inputMode="url"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <span className="cx-tv-form__hint">{t('compact.tv.setup.addressHint')}</span>
        </div>

        <div className="cx-tv-form__field">
          <label htmlFor={tokenId}>{t('compact.tv.setup.token')}</label>
          {changingToken ? (
            <input
              id={tokenId}
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
            />
          ) : (
            <div className="cx-tv-form__saved">
              <span id={tokenId}>{t('compact.tv.setup.tokenSaved')}</span>
              <button type="button" className="cx-link-button" onClick={() => setChangingToken(true)}>
                {t('compact.tv.setup.changeToken')}
              </button>
            </div>
          )}
          {changingToken && config ? (
            <button
              type="button"
              className="cx-link-button cx-tv-form__keep"
              onClick={() => {
                setToken('');
                setChangingToken(false);
              }}
            >
              {t('compact.tv.setup.keepToken')}
            </button>
          ) : null}
        </div>

        {message ? (
          <p className="cx-tv-note cx-tv-note--error" role="alert">
            {t(message)}
          </p>
        ) : null}

        <button type="submit" className="cx-tv-button cx-tv-button--primary" disabled={saving}>
          {saving ? t('compact.tv.setup.saving') : t('compact.tv.setup.save')}
        </button>
      </form>
    </DetailSheet>
  );
}
