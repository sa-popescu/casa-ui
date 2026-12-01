// Home Assistant on the network: the addresses it is reached at, at home and
// from outside, and the network adapters it listens on.

import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { HA_NETWORK_ADAPTERS_TYPE, HA_NETWORK_TYPE, HA_NETWORK_URLS_TYPE, HA_URL, parseHaNetwork, type HaNetwork } from '../../../services/haSystemProtocol';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HA_INPUT_CLASS } from './HaItemForm';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const NETWORK_MESSAGE = { type: HA_NETWORK_TYPE };

/** What is typed in an address field, as Home Assistant keeps it; null when it cannot be one. */
export function normalizeHaUrl(text: string): string | null {
  const value = text.trim().replace(/\/+$/, '');
  if (value === '') return '';
  return HA_URL.test(value) ? value : null;
}

export function HaNetworkPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, NETWORK_MESSAGE, parseHaNetwork);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [current, setCurrent] = useState<HaNetwork | null>(null);
  const [urls, setUrls] = useState({ internal: '', external: '' });

  const network = current ?? (state.status === 'ready' ? state.value : null);
  useEffect(() => {
    if (network) setUrls({ internal: network.internalUrl, external: network.externalUrl });
  }, [network?.internalUrl, network?.externalUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!network) return <HaAdminStatusNotice status={state.status === 'ready' ? 'error' : state.status} />;

  const saveUrls = async () => {
    const internal = normalizeHaUrl(urls.internal);
    const external = normalizeHaUrl(urls.external);
    if (internal === null || external === null) {
      action.setFeedback({ tone: 'danger', text: t('haSettings.network.badUrl') });
      return;
    }
    const answer = await action.run('urls', { type: HA_NETWORK_URLS_TYPE, internal_url: internal, external_url: external }, t('haSettings.network.saved'));
    const next = parseHaNetwork(answer);
    if (next) setCurrent(next);
  };

  const automatic = network.configured.length === 0;
  const setAdapters = async (adapters: string[]) => {
    const answer = await action.run('adapters', { type: HA_NETWORK_ADAPTERS_TYPE, adapters }, t('haSettings.network.saved'));
    const next = parseHaNetwork(answer);
    if (next) setCurrent(next);
  };
  const feedback =
    action.feedback?.tone === 'danger' && action.feedback.text === 'invalid_url' ? { tone: 'danger' as const, text: t('haSettings.network.badUrl') } : action.feedback;
  const urlsChanged = urls.internal !== network.internalUrl || urls.external !== network.externalUrl;

  return (
    <div className="space-y-4">
      <HaListHeader
        text={t('haSettings.network.summary')}
        busy={state.status === 'ready' && state.refreshing}
        onRefresh={() => {
          setCurrent(null);
          void refresh();
        }}
      />
      <HaAdminFeedbackLine feedback={feedback} />
      <form
        className="dashboard-content-surface space-y-3 rounded-xl p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void saveUrls();
        }}
      >
        <h3 className="text-sm font-semibold">{t('haSettings.network.addresses')}</h3>
        {(['internal', 'external'] as const).map((key) => (
          <label key={key} className="block space-y-1.5">
            <span className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">{t(key === 'internal' ? 'haSettings.network.internal' : 'haSettings.network.external')}</span>
            <input
              className={HA_INPUT_CLASS}
              inputMode="url"
              autoCapitalize="none"
              placeholder={key === 'internal' ? 'http://192.168.1.10:8123' : 'https://casa.example.org'}
              value={urls[key]}
              maxLength={255}
              onChange={(event) => setUrls((value) => ({ ...value, [key]: event.target.value }))}
            />
          </label>
        ))}
        <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.network.addressesHint')}</p>
        <HaSmallButton busy={action.busyKey === 'urls'} disabled={!urlsChanged} onClick={() => void saveUrls()}>
          {t('haSettings.form.save')}
        </HaSmallButton>
      </form>
      {network.available ? (
        <section className="dashboard-content-surface space-y-3 rounded-xl p-4">
          <h3 className="text-sm font-semibold">{t('haSettings.network.adapters')}</h3>
          <div className="flex min-h-11 items-center gap-3">
            <span className="min-w-0 flex-1 text-sm">{t('haSettings.network.automatic')}</span>
            <GlassToggle
              checked={automatic}
              label={t('haSettings.network.automatic')}
              busy={action.busyKey === 'adapters'}
              onChange={(on) => void setAdapters(on ? [] : network.adapters.filter((adapter) => adapter.enabled).map((adapter) => adapter.name))}
            />
          </div>
          {network.adapters.map((adapter) => {
            const on = automatic ? adapter.enabled : network.configured.includes(adapter.name);
            return (
              <div key={adapter.name} className={`space-y-0.5 ${automatic ? 'opacity-60' : ''}`}>
                <div className="flex min-h-11 items-center gap-3">
                  <span className="min-w-0 flex-1 text-sm">
                    {adapter.name}
                    {adapter.isDefault ? <span className="ml-2 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.network.default')}</span> : null}
                  </span>
                  <GlassToggle
                    checked={on}
                    label={adapter.name}
                    disabled={automatic || action.busyKey === 'adapters'}
                    onChange={(next) => {
                      const chosen = next ? [...network.configured, adapter.name] : network.configured.filter((name) => name !== adapter.name);
                      if (chosen.length > 0) void setAdapters(chosen);
                    }}
                  />
                </div>
                <p className="break-all text-xs text-[color:var(--ui-text-tertiary)]">{[...adapter.ipv4, ...adapter.ipv6].join(' · ') || t('haSettings.network.noAddress')}</p>
              </div>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}
