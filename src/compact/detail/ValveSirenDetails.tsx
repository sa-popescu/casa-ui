import { useState } from 'react';
import { ArrowDown, ArrowUp, BellOff, Siren, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityState } from '../../types/ha';
import { ChoiceRow, DetailSection, RangeField, humanizeOption, numberAttribute } from './DetailParts';
import { ActionButton, StatusLine } from './DeviceParts';

export type ValveCommands = {
  onOpen: () => void;
  onClose: () => void;
  onStop: () => void;
  onPosition: (position: number) => void;
};

export type SirenCommands = {
  onTurnOn: (tone?: string) => void;
  onTurnOff: () => void;
};

// Home Assistant's valve and siren feature bits.
const VALVE_SET_POSITION = 4;
const VALVE_STOP = 8;
const SIREN_TONES = 4;

function features(entity: MockEntityState) {
  return entity.supportedFeatures ?? numberAttribute(entity.rawAttributes, 'supported_features') ?? 0;
}

// A water or gas valve: open, stop, close, and a position when it has one.
export function ValveDetail({ entity, commands }: { entity: MockEntityState; commands: ValveCommands }) {
  const { t, formatNumber } = useI18n();
  const supported = features(entity);
  const position = numberAttribute(entity.rawAttributes, 'current_position');
  const moving = entity.state === 'opening' || entity.state === 'closing';

  return (
    <>
      <div className="cx-button-row">
        <button type="button" className="cx-secondary-button" onClick={commands.onOpen} disabled={entity.state === 'open' && !moving}>
          <ArrowUp size={16} aria-hidden="true" />
          {t('compact.detail.coverOpen')}
        </button>
        {(supported & VALVE_STOP) !== 0 ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onStop}>
            <Square size={14} aria-hidden="true" />
            {t('compact.detail.coverStop')}
          </button>
        ) : null}
        <button type="button" className="cx-secondary-button" onClick={commands.onClose} disabled={entity.state === 'closed'}>
          <ArrowDown size={16} aria-hidden="true" />
          {t('compact.detail.coverClose')}
        </button>
      </div>
      {(supported & VALVE_SET_POSITION) !== 0 && position !== undefined ? (
        <RangeField
          label={t('compact.detail.position')}
          value={position}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onPosition}
        />
      ) : null}
    </>
  );
}

// `available_tones` is a list of names or a map of id to name.
function toneOptions(raw: unknown): Array<{ value: string; label: string }> {
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
      .map((item) => ({ value: String(item), label: humanizeOption(String(item)) }));
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>).map(([value, label]) => ({
      value,
      label: typeof label === 'string' && label.trim() ? label : humanizeOption(value),
    }));
  }
  return [];
}

// A siren: sounds or goes quiet on a deliberate button, with the tone picked
// first when the siren has several.
export function SirenDetail({ entity, commands }: { entity: MockEntityState; commands: SirenCommands }) {
  const { t } = useI18n();
  const isOn = entity.state === 'on';
  const tones = (features(entity) & SIREN_TONES) !== 0 ? toneOptions(entity.rawAttributes?.available_tones) : [];
  const [tone, setTone] = useState<string | undefined>(undefined);

  return (
    <>
      {isOn ? <StatusLine tone="error">{t('detailDevices.state.sounding')}</StatusLine> : null}
      {isOn ? (
        <ActionButton icon={BellOff} label={t('detailDevices.detail.sirenOff')} onClick={commands.onTurnOff} />
      ) : (
        <ActionButton icon={Siren} label={t('detailDevices.detail.sirenOn')} onClick={() => commands.onTurnOn(tone)} />
      )}
      {tones.length > 1 ? (
        <DetailSection title={t('detailDevices.detail.tone')}>
          <ChoiceRow label={t('detailDevices.detail.tone')} options={tones} value={tone} onChange={setTone} />
        </DetailSection>
      ) : null}
    </>
  );
}
