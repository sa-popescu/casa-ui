// Home Assistant's general settings: the home's name, where it is, its
// units, time zone, currency, country and language.

import { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_CORE_CONFIG_TYPE, HA_CORE_UPDATE_TYPE, parseHaCoreConfig, type HaCoreConfig } from '../../../services/haCollectionsProtocol';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice } from './HaAdminParts';
import { HaItemForm, buildHaPayload, type HaFormField, type HaFormValues } from './HaItemForm';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const CONFIG_MESSAGE = { type: HA_CORE_CONFIG_TYPE };

const TIME_ZONES: readonly string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
})();

const CURRENCIES = ['RON', 'EUR', 'USD', 'GBP', 'CHF', 'HUF', 'BGN', 'MDL', 'PLN', 'CZK'];
const COUNTRIES = ['RO', 'MD', 'IT', 'FR', 'DE', 'AT', 'HU', 'BG', 'ES', 'GB', 'US'];
const LANGUAGES = ['ro', 'en', 'fr', 'it', 'de', 'hu', 'es'];

/** The form's values from Home Assistant's answer. */
export function generalFormValues(config: HaCoreConfig): HaFormValues {
  const text = (value: number | null) => (value === null ? '' : String(value));
  return {
    location_name: config.locationName,
    latitude: text(config.latitude),
    longitude: text(config.longitude),
    elevation: text(config.elevation),
    radius: text(config.radius),
    unit_system: config.unitSystem,
    time_zone: config.timeZone,
    currency: config.currency,
    country: config.country ?? '',
    language: config.language,
  };
}

function withCurrent(list: readonly string[], current: string) {
  return current && !list.includes(current) ? [current, ...list] : [...list];
}

export function HaGeneralPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, CONFIG_MESSAGE, parseHaCoreConfig);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const config = state.status === 'ready' ? state.value : null;

  const fields = useMemo((): HaFormField[] => {
    const regionName = (code: string, type: 'region' | 'currency' | 'language') => {
      try {
        return new Intl.DisplayNames(undefined, { type }).of(code) ?? code;
      } catch {
        return code;
      }
    };
    return [
      { key: 'location_name', kind: 'name', label: 'haSettings.general.name', required: true },
      { key: 'latitude', kind: 'number', label: 'haSettings.form.latitude' },
      { key: 'longitude', kind: 'number', label: 'haSettings.form.longitude' },
      { key: 'elevation', kind: 'int', label: 'haSettings.general.elevation' },
      { key: 'radius', kind: 'int', label: 'haSettings.general.radius' },
      {
        key: 'unit_system',
        kind: 'choice',
        label: 'haSettings.general.units',
        required: true,
        choices: [
          { value: 'metric', label: t('haSettings.general.metric') },
          { value: 'us_customary', label: t('haSettings.general.usCustomary') },
        ],
      },
      {
        key: 'time_zone',
        kind: 'choice',
        label: 'haSettings.general.timeZone',
        required: true,
        choices: withCurrent(TIME_ZONES, config?.timeZone ?? '').map((zone) => ({ value: zone, label: zone.replaceAll('_', ' ') })),
      },
      {
        key: 'currency',
        kind: 'choice',
        label: 'haSettings.general.currency',
        required: true,
        choices: withCurrent(CURRENCIES, config?.currency ?? '').map((code) => ({ value: code, label: `${code} · ${regionName(code, 'currency')}` })),
      },
      {
        key: 'country',
        kind: 'choice',
        label: 'haSettings.general.country',
        choices: withCurrent(COUNTRIES, config?.country ?? '').map((code) => ({ value: code, label: regionName(code, 'region') })),
      },
      {
        key: 'language',
        kind: 'choice',
        label: 'haSettings.general.language',
        required: true,
        choices: withCurrent(LANGUAGES, config?.language ?? '').map((code) => ({ value: code, label: regionName(code, 'language') })),
      },
    ];
  }, [config?.country, config?.currency, config?.language, config?.timeZone, t]);

  if (!config) return state.status === 'ready' ? null : <HaAdminStatusNotice status={state.status} />;
  const initial = generalFormValues(config);

  const save = async (values: HaFormValues) => {
    const built = buildHaPayload(fields, values, initial);
    if ('invalid' in built) {
      action.setFeedback({ tone: 'danger', text: t('haSettings.form.invalid', { field: t(built.invalid.label) }) });
      return;
    }
    if (Object.keys(built.payload).length === 0) {
      action.setFeedback({ tone: 'ok', text: t('haSettings.general.nothingChanged') });
      return;
    }
    const answer = await action.run('save', { type: HA_CORE_UPDATE_TYPE, ...built.payload }, t('haSettings.general.saved'));
    if (answer !== undefined) await refresh();
  };

  return (
    <div className="space-y-3">
      <HaAdminFeedbackLine feedback={action.feedback} />
      <div className="dashboard-content-surface rounded-xl p-4">
        <HaItemForm
          key={JSON.stringify(initial)}
          fields={fields}
          initial={initial}
          submitLabel={t('haSettings.form.save')}
          busy={action.busyKey === 'save'}
          onSubmit={(values) => void save(values)}
        />
      </div>
      {config.version ? (
        <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.general.version', { version: config.version })}</p>
      ) : null}
    </div>
  );
}
