import React from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type {
  ConsumptionCardId,
  ConsumptionEntityConfig,
  ConsumptionEntityField,
  MeasuredApplianceConfig,
  MeasuredApplianceField,
} from '../../hooks/useConsumptionConfig';
import GlassCombobox from '../ui/GlassCombobox';
import { useI18n } from '../../i18n/I18nProvider';

type Translate = ReturnType<typeof useI18n>['t'];
type TranslationKeyOf = Parameters<Translate>[0];

type ConsumptionEditorSidebarProps = {
  selectedCardId: ConsumptionCardId | null;
  onSelectCard: (cardId: ConsumptionCardId) => void;
  config: ConsumptionEntityConfig;
  haEntityIds: string[];
  haConnected: boolean;
  onUpdateConfigField: (field: ConsumptionEntityField, value: string) => void;
  onUpdateApplianceField: (applianceId: string, field: MeasuredApplianceField, value: string) => void;
  onAddAppliance: () => void;
  onRemoveAppliance: (applianceId: string) => void;
  onResetConfig: () => void;
  variant?: 'sidebar' | 'sheet';
  onClose?: () => void;
};

type BuildingField = {
  field: ConsumptionEntityField;
  labelKey: TranslationKeyOf;
  placeholder: string;
};

/**
 * The e-bloc.ro integration always creates these three entity ids, so they are
 * accurate placeholders rather than guesses.
 */
const BUILDING_FIELDS: BuildingField[] = [
  {
    field: 'buildingAccountEntityId',
    labelKey: 'settings.consumption.field.buildingAccount',
    placeholder: 'sensor.date_client',
  },
  {
    field: 'buildingMeterIndexEntityId',
    labelKey: 'settings.consumption.field.buildingMeterIndex',
    placeholder: 'sensor.index_contor',
  },
  {
    field: 'buildingPaymentsEntityId',
    labelKey: 'settings.consumption.field.buildingPayments',
    placeholder: 'sensor.plati_si_chitante',
  },
];

type ApplianceField = {
  field: Exclude<MeasuredApplianceField, 'label'>;
  labelKey: TranslationKeyOf;
  placeholder: string;
};

const APPLIANCE_FIELDS: ApplianceField[] = [
  {
    field: 'powerEntityId',
    labelKey: 'settings.consumption.field.appliancePower',
    placeholder: 'sensor.socket_power',
  },
  {
    field: 'todayEnergyEntityId',
    labelKey: 'settings.consumption.field.applianceToday',
    placeholder: 'sensor.socket_today_s_consumption',
  },
  {
    field: 'monthEnergyEntityId',
    labelKey: 'settings.consumption.field.applianceMonth',
    placeholder: 'sensor.socket_this_month_s_consumption',
  },
];

const CARD_OPTIONS: Array<{ id: ConsumptionCardId; labelKey: TranslationKeyOf }> = [
  { id: 'building', labelKey: 'settings.consumption.building' },
  { id: 'appliances', labelKey: 'settings.consumption.appliances' },
];

function EntityField({
  label,
  value,
  placeholder,
  entitySuggestions,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  entitySuggestions: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <p className="mb-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">{label}</p>
      <GlassCombobox value={value} options={entitySuggestions} onChange={onChange} placeholder={placeholder} />
    </label>
  );
}

function ApplianceEditor({
  appliance,
  position,
  entitySuggestions,
  onUpdateApplianceField,
  onRemoveAppliance,
}: {
  appliance: MeasuredApplianceConfig;
  position: number;
  entitySuggestions: string[];
  onUpdateApplianceField: (applianceId: string, field: MeasuredApplianceField, value: string) => void;
  onRemoveAppliance: (applianceId: string) => void;
}) {
  const { t, formatNumber } = useI18n();
  const removeLabel = t('settings.consumption.appliance.remove');

  return (
    <div className="dashboard-content-surface space-y-4 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
          {t('settings.consumption.appliance.title', { position: formatNumber(position) })}
        </p>
        <button
          type="button"
          onClick={() => onRemoveAppliance(appliance.id)}
          className="glass-button inline-flex h-8 w-8 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] transition-colors hover:text-[color:var(--ui-text-primary)]"
          aria-label={removeLabel}
          title={removeLabel}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>

      <label className="block">
        <p className="mb-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
          {t('settings.consumption.field.applianceLabel')}
        </p>
        <input
          type="text"
          value={appliance.label}
          onChange={(event) => onUpdateApplianceField(appliance.id, 'label', event.target.value)}
          className="w-full rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 py-2 text-sm text-[color:var(--ui-text-primary)] outline-none transition-colors focus:border-[color:var(--ui-border-strong)]"
        />
      </label>

      {APPLIANCE_FIELDS.map((item) => (
        <EntityField
          key={item.field}
          label={t(item.labelKey)}
          value={appliance[item.field]}
          placeholder={item.placeholder}
          entitySuggestions={entitySuggestions}
          onChange={(nextValue) => onUpdateApplianceField(appliance.id, item.field, nextValue)}
        />
      ))}
    </div>
  );
}

export function ConsumptionEditorSidebar({
  selectedCardId,
  onSelectCard,
  config,
  haEntityIds,
  haConnected,
  onUpdateConfigField,
  onUpdateApplianceField,
  onAddAppliance,
  onRemoveAppliance,
  onResetConfig,
  variant = 'sidebar',
  onClose,
}: ConsumptionEditorSidebarProps) {
  const { t } = useI18n();
  const entitySuggestions = haEntityIds.filter(
    (entityId) =>
      entityId.startsWith('sensor.') ||
      entityId.startsWith('number.') ||
      entityId.startsWith('input_number.') ||
      entityId.startsWith('utility_meter.'),
  );
  const activeCardId = selectedCardId ?? 'building';
  const isSheet = variant === 'sheet';

  return (
    <aside
      className={
        isSheet
          ? 'flex h-full min-h-0 w-full flex-col p-3 pt-1 sm:p-4'
          : 'liquid-glass-panel h-full min-h-0 w-[clamp(17rem,28vw,25rem)] shrink-0 rounded-[2rem] p-5'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--ui-text-tertiary)]">
            {t('settings.consumption.configuration')}
          </p>
          <h3 className="mt-2 text-xl font-semibold">{t('settings.consumption.details')}</h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetConfig}
            className="glass-button rounded-xl px-3 py-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ui-text-secondary)] transition-colors"
          >
            {t('settings.consumption.reset')}
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="glass-button inline-flex h-9 w-9 items-center justify-center rounded-full text-[color:var(--ui-text-secondary)] transition-colors hover:text-[color:var(--ui-text-primary)]"
              aria-label={t('settings.consumption.close')}
              title={t('settings.consumption.close')}
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        {CARD_OPTIONS.map((item) => {
          const active = activeCardId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectCard(item.id)}
              className={`rounded-xl border px-3 py-2 text-xs uppercase tracking-[0.16em] transition-colors ${
                active
                  ? 'liquid-glass-selection border-[color:var(--ui-border-strong)] text-[color:var(--ui-text-primary)]'
                  : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-secondary)]'
              }`}
            >
              {t(item.labelKey)}
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex h-[calc(100%-9.5rem)] min-h-0 flex-col">
        <div className="glass-scrollbar space-y-5 overflow-y-auto pr-1">
          {activeCardId === 'building' ? (
            <div className="dashboard-content-surface space-y-4 rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
                {t('settings.consumption.sources')}
              </p>
              {BUILDING_FIELDS.map((item) => (
                <EntityField
                  key={item.field}
                  label={t(item.labelKey)}
                  value={config[item.field]}
                  placeholder={item.placeholder}
                  entitySuggestions={entitySuggestions}
                  onChange={(nextValue) => onUpdateConfigField(item.field, nextValue)}
                />
              ))}
            </div>
          ) : (
            <>
              {config.appliances.length === 0 ? (
                <div className="dashboard-content-surface rounded-2xl border-dashed p-4">
                  <p className="text-sm text-[color:var(--ui-text-secondary)]">
                    {t('settings.consumption.appliance.empty')}
                  </p>
                </div>
              ) : (
                config.appliances.map((appliance, index) => (
                  <ApplianceEditor
                    key={appliance.id}
                    appliance={appliance}
                    position={index + 1}
                    entitySuggestions={entitySuggestions}
                    onUpdateApplianceField={onUpdateApplianceField}
                    onRemoveAppliance={onRemoveAppliance}
                  />
                ))
              )}

              <button
                type="button"
                onClick={onAddAppliance}
                className="glass-button flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-[color:var(--ui-text-primary)] transition-colors"
              >
                <Plus size={15} aria-hidden="true" />
                {t('settings.consumption.appliance.add')}
              </button>
            </>
          )}
        </div>

        <p className="mt-4 text-[11px] text-[color:var(--ui-text-tertiary)]">
          {haConnected && entitySuggestions.length > 0
            ? t('settings.consumption.suggestions')
            : t('settings.consumption.noSuggestions')}
        </p>
      </div>
    </aside>
  );
}

export default ConsumptionEditorSidebar;
