import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import { DetailSection, PowerButton, RangeField, numberAttribute, stringList } from './DetailParts';

export type LightCommands = {
  onPower: () => void;
  onBrightness: (percent: number) => void;
  onColorTemp: (kelvin: number) => void;
  onColor: (hs: [number, number]) => void;
};

// A few colours one tap away; the full picker stays in "All controls".
const SWATCHES: Array<{ key: TranslationKey; hs: [number, number]; css: string }> = [
  { key: 'controls.light.color.amber', hs: [36, 90], css: 'hsl(36 95% 55%)' },
  { key: 'controls.light.color.blue', hs: [220, 80], css: 'hsl(220 85% 58%)' },
  { key: 'controls.light.color.green', hs: [130, 70], css: 'hsl(130 60% 45%)' },
  { key: 'controls.light.color.purple', hs: [275, 70], css: 'hsl(275 65% 58%)' },
];

const COLOR_MODES = new Set(['hs', 'xy', 'rgb', 'rgbw', 'rgbww']);

export function LightDetail({ entity, commands }: { entity: MockEntityState; commands: LightCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const isOn = entity.state === 'on' || entity.toggleOn === true;
  const colorModes = stringList(attributes?.supported_color_modes);
  const dims = colorModes.length === 0 ? typeof entity.brightness === 'number' : colorModes.some((mode) => mode !== 'onoff');
  const hasColorTemp = colorModes.includes('color_temp');
  const hasColor = colorModes.some((mode) => COLOR_MODES.has(mode));
  const brightness = typeof entity.brightness === 'number' ? entity.brightness : isOn ? 100 : 0;
  const minKelvin = numberAttribute(attributes, 'min_color_temp_kelvin') ?? 2200;
  const maxKelvin = numberAttribute(attributes, 'max_color_temp_kelvin') ?? 6500;
  const kelvin = numberAttribute(attributes, 'color_temp_kelvin') ?? Math.round((minKelvin + maxKelvin) / 2);

  return (
    <>
      <PowerButton isOn={isOn} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />

      {dims ? (
        <RangeField
          label={t('controls.light.brightness')}
          value={isOn ? brightness : 0}
          min={1}
          max={100}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onBrightness}
        />
      ) : null}

      {hasColorTemp ? (
        <RangeField
          label={t('controls.light.colorTemperature')}
          value={kelvin}
          min={minKelvin}
          max={maxKelvin}
          step={50}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })} K`}
          ends={[t('compact.detail.warm'), t('compact.detail.cool')]}
          onCommit={commands.onColorTemp}
        />
      ) : null}

      {hasColor ? (
        <DetailSection title={t('controls.light.color')}>
          <div className="cx-swatches">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch.key}
                type="button"
                className="cx-swatch"
                style={{ background: swatch.css }}
                onClick={() => commands.onColor(swatch.hs)}
                aria-label={t('compact.detail.setColor', { color: t(swatch.key) })}
              />
            ))}
          </div>
        </DetailSection>
      ) : null}
    </>
  );
}
