import React from 'react';
import { Gauge, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  ConsumptionCardId,
  ConsumptionEntityConfig,
  ConsumptionEntityField,
  MeasuredApplianceConfig,
  MeasuredApplianceField,
} from '../../hooks/useConsumptionConfig';
import { DetailSheet, SegmentedControl } from '../compact';
import GlassCombobox from '../ui/GlassCombobox';
import { useI18n } from '../../i18n/I18nProvider';
import './consumptionEditor.css';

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

// The suggestion list opens in a portal; above the compact sheet (201) and
// below the app's dialogs.
const SUGGESTIONS_Z_INDEX = 220;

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
    <GlassCombobox
      variant="compact"
      label={label}
      value={value}
      options={entitySuggestions}
      onChange={onChange}
      placeholder={placeholder}
      portalZIndex={SUGGESTIONS_Z_INDEX}
    />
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
  const titleId = React.useId();
  const removeLabel = t('settings.consumption.appliance.remove');

  return (
    <section className="cx-consumption-editor__group" aria-labelledby={titleId}>
      <div className="cx-consumption-editor__group-head">
        <h3 id={titleId} className="cx-consumption-editor__group-title">
          {t('settings.consumption.appliance.title', { position: formatNumber(position) })}
        </h3>
        <button
          type="button"
          onClick={() => onRemoveAppliance(appliance.id)}
          className="cx-consumption-editor__icon-button"
          aria-label={removeLabel}
          aria-describedby={titleId}
          title={removeLabel}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>

      <label className="cx-consumption-editor__field">
        <span className="cx-consumption-editor__label">{t('settings.consumption.field.applianceLabel')}</span>
        <input
          type="text"
          value={appliance.label}
          onChange={(event) => onUpdateApplianceField(appliance.id, 'label', event.target.value)}
          className="cx-consumption-editor__input"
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
    </section>
  );
}

// The fields themselves, the same in the phone sheet and the desktop panel.
function ConsumptionEditorBody({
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
}: ConsumptionEditorSidebarProps) {
  const { t } = useI18n();
  const sourcesId = React.useId();
  const entitySuggestions = haEntityIds.filter(
    (entityId) =>
      entityId.startsWith('sensor.') ||
      entityId.startsWith('number.') ||
      entityId.startsWith('input_number.') ||
      entityId.startsWith('utility_meter.'),
  );
  const activeCardId = selectedCardId ?? 'building';

  return (
    <div className="cx-consumption-editor">
      <SegmentedControl
        label={t('consumption.editor.card')}
        options={CARD_OPTIONS.map((item) => ({ value: item.id, label: t(item.labelKey) }))}
        value={activeCardId}
        onChange={onSelectCard}
      />

      {activeCardId === 'building' ? (
        <section className="cx-consumption-editor__group" aria-labelledby={sourcesId}>
          <h3 id={sourcesId} className="cx-consumption-editor__group-title">
            {t('settings.consumption.sources')}
          </h3>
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
        </section>
      ) : (
        <>
          {config.appliances.length === 0 ? (
            <p className="cx-consumption-editor__empty">{t('settings.consumption.appliance.empty')}</p>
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

          <button type="button" onClick={onAddAppliance} className="cx-consumption-editor__button">
            <Plus size={16} aria-hidden="true" />
            {t('settings.consumption.appliance.add')}
          </button>
        </>
      )}

      <p className="cx-consumption-editor__hint">
        {haConnected && entitySuggestions.length > 0
          ? t('settings.consumption.suggestions')
          : t('settings.consumption.noSuggestions')}
      </p>

      <button
        type="button"
        onClick={onResetConfig}
        className="cx-consumption-editor__button cx-consumption-editor__reset"
      >
        <RotateCcw size={16} aria-hidden="true" />
        {t('settings.consumption.reset')}
      </button>
    </div>
  );
}

/**
 * Which Home Assistant entities feed the Consumption page. On a phone it is a
 * compact sheet opened in edit mode; on wider screens a panel beside the page.
 */
export function ConsumptionEditorSidebar(props: ConsumptionEditorSidebarProps) {
  const { variant = 'sidebar', onClose } = props;
  const { t } = useI18n();
  const titleId = React.useId();

  if (variant === 'sheet') {
    return (
      <>
        <DetailSheet
          open
          onClose={onClose ?? (() => undefined)}
          title={t('settings.consumption.details')}
          subtitle={t('settings.consumption.configuration')}
          icon={Gauge}
          closeLabel={t('settings.consumption.close')}
        >
          <ConsumptionEditorBody {...props} />
        </DetailSheet>
      </>
    );
  }

  return (
    <aside className="cx-consumption-panel" aria-labelledby={titleId}>
      <header className="cx-consumption-panel__header">
        <span className="cx-consumption-panel__eyebrow">{t('settings.consumption.configuration')}</span>
        <h2 id={titleId} className="cx-consumption-panel__title">
          {t('settings.consumption.details')}
        </h2>
      </header>
      <div className="cx-consumption-panel__body">
        <ConsumptionEditorBody {...props} />
      </div>
    </aside>
  );
}

export default ConsumptionEditorSidebar;
