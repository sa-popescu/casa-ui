// What Home Assistant's Energy dashboard counts: its sources (the grid, the
// sun, a battery, gas, water) with their sensors, and the devices it follows
// one by one, which are added and removed here.

import { useState } from 'react';
import { ExternalLink, Plus, Zap } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { HA_ENERGY_DEVICE_TYPE, HA_ENERGY_TYPE, parseHaEnergy, type HaEnergy } from '../../../services/haSystemProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { HA_INPUT_CLASS } from './HaItemForm';
import { openHaEmbeddedPage } from './haEmbeddedOpen';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const ENERGY_MESSAGE = { type: HA_ENERGY_TYPE };

const SOURCE_KEYS: Record<string, TranslationKey> = {
  grid: 'haSettings.energy.source.grid',
  solar: 'haSettings.energy.source.solar',
  battery: 'haSettings.energy.source.battery',
  gas: 'haSettings.energy.source.gas',
  water: 'haSettings.energy.source.water',
};

export function HaEnergyPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, ENERGY_MESSAGE, parseHaEnergy);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [choice, setChoice] = useState('');
  const [override, setOverride] = useState<HaEnergy | null>(null);

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;
  const energy = override ?? state.value;
  const openInHa = (
    <HaSmallButton onClick={() => openHaEmbeddedPage('energy', onNavigate)}>
      <ExternalLink size={12} aria-hidden="true" />
      {t('haSettings.energy.sourcesInHa')}
    </HaSmallButton>
  );
  if (!energy.available) {
    return (
      <div className="dashboard-content-surface space-y-3 rounded-xl px-4 py-4">
        <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.energy.unavailable')}</p>
        {openInHa}
      </div>
    );
  }

  const change = async (statisticId: string, add: boolean, name: string) => {
    const message: Record<string, unknown> = { type: HA_ENERGY_DEVICE_TYPE, statistic_id: statisticId, add };
    if (add) message.name = name;
    const answer = await action.run(`device:${statisticId}`, message, t(add ? 'haSettings.energy.added' : 'haSettings.energy.removed', { name }));
    const next = parseHaEnergy(answer);
    if (next) {
      setOverride(next);
      setChoice('');
    }
  };

  const chosen = energy.candidates.find((candidate) => candidate.statisticId === choice);
  return (
    <div className="space-y-4">
      <HaListHeader
        text={t('haSettings.energy.summary', { sources: energy.sources.length, devices: energy.devices.length })}
        busy={state.refreshing}
        onRefresh={() => {
          setOverride(null);
          void refresh();
        }}
      />
      <HaAdminFeedbackLine feedback={action.feedback} />
      <section className="space-y-2">
        <h3 className="px-1 text-sm font-semibold">{t('haSettings.energy.sources')}</h3>
        {energy.sources.length === 0 ? (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.energy.noSources')}</p>
        ) : (
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {energy.sources.map((source, index) => (
              <li key={`${source.type}:${index}`} className="px-4 py-3">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Zap size={14} aria-hidden="true" />
                  {source.name || (SOURCE_KEYS[source.type] ? t(SOURCE_KEYS[source.type]!) : source.type)}
                </p>
                <p className="mt-0.5 text-xs text-[color:var(--ui-text-secondary)]">{source.stats.map((stat) => stat.name).join(' · ') || '—'}</p>
              </li>
            ))}
          </ul>
        )}
        {openInHa}
      </section>
      <section className="space-y-2">
        <h3 className="px-1 text-sm font-semibold">{t('haSettings.energy.devices')}</h3>
        {energy.devices.length > 0 ? (
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {energy.devices.map((device) => (
              <li key={device.statisticId} className="flex min-h-12 min-w-0 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{device.name}</span>
                  {device.name !== device.statisticId ? <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">{device.statisticId}</span> : null}
                </span>
                <HaSmallButton tone="danger" busy={action.busyKey === `device:${device.statisticId}`} onClick={() => void change(device.statisticId, false, device.name)}>
                  {t('haSettings.energy.remove')}
                </HaSmallButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.energy.noDevices')}</p>
        )}
        {energy.candidates.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t('haSettings.energy.addDevice')} className={`${HA_INPUT_CLASS} flex-1 sm:max-w-sm`} value={choice} onChange={(event) => setChoice(event.target.value)}>
              <option value="">{t('haSettings.energy.chooseSensor')}</option>
              {energy.candidates.map((candidate) => (
                <option key={candidate.statisticId} value={candidate.statisticId}>
                  {candidate.name}
                </option>
              ))}
            </select>
            <HaSmallButton disabled={!chosen} busy={chosen ? action.busyKey === `device:${chosen.statisticId}` : false} onClick={() => chosen && void change(chosen.statisticId, true, chosen.name)}>
              <Plus size={12} aria-hidden="true" />
              {t('haSettings.energy.addDevice')}
            </HaSmallButton>
          </div>
        ) : (
          <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.energy.noCandidates')}</p>
        )}
      </section>
    </div>
  );
}
