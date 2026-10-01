import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaEntityState } from '../../types/ha';
import { DetailSection, PowerButton, RangeField, numberAttribute, stringAttribute, stringList } from './DetailParts';
import { SelectField } from './DeviceParts';
import './detailExtras.css';

export type LightCommands = {
  onPower: () => void;
  onBrightness: (percent: number) => void;
  onColorTemp: (kelvin: number) => void;
  onColor: (hs: [number, number]) => void;
  // The light's own effects (a WLED preset, a colour loop), when it has any.
  onEffect?: (effect: string) => void;
};

// A few colours one tap away, and the system colour picker for any other.
const SWATCHES: Array<{ key: TranslationKey; hs: [number, number]; css: string }> = [
  { key: 'controls.light.color.amber', hs: [36, 90], css: 'hsl(36 95% 55%)' },
  { key: 'controls.light.color.blue', hs: [220, 80], css: 'hsl(220 85% 58%)' },
  { key: 'controls.light.color.green', hs: [130, 70], css: 'hsl(130 60% 45%)' },
  { key: 'controls.light.color.purple', hs: [275, 70], css: 'hsl(275 65% 58%)' },
];

const COLOR_MODES = new Set(['hs', 'xy', 'rgb', 'rgbw', 'rgbww']);

// Whether the light shows this swatch now: close enough in hue and saturation,
// since the bulb reports back a colour rounded to what it can make.
function matchesSwatch(current: [number, number] | undefined, swatch: [number, number]) {
  if (!current) return false;
  const hueDistance = Math.abs(current[0] - swatch[0]) % 360;
  return Math.min(hueDistance, 360 - hueDistance) <= 12 && Math.abs(current[1] - swatch[1]) <= 15;
}

// Home Assistant's hs_color is HSV hue (0–360) and saturation (0–100); the
// picker speaks hex at full value.
export function hsToHex([hue, saturation]: [number, number]): string {
  const s = Math.min(100, Math.max(0, saturation)) / 100;
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6;
    const value = 1 - s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function hexToHs(hex: string): [number, number] | undefined {
  const digits = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (!digits) return undefined;
  const value = Number.parseInt(digits, 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }
  if (hue < 0) hue += 360;
  const saturation = max === 0 ? 0 : (delta / max) * 100;
  return [Math.round(hue), Math.round(saturation)];
}

// The native colour input reports every step of a drag as input; the light
// gets one command, when the picker closes on a colour.
function CustomColorInput({ value, label, onPick }: { value: string; label: string; onPick: (hex: string) => void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // Follows the light's colour, except while the picker is in use.
  useEffect(() => {
    const input = ref.current;
    if (input && document.activeElement !== input) input.value = value;
  }, [value]);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const handleChange = () => onPickRef.current(input.value);
    input.addEventListener('change', handleChange);
    return () => input.removeEventListener('change', handleChange);
  }, []);
  return (
    <label className="cx-swatch cx-swatch--custom" title={label}>
      <input ref={ref} type="color" defaultValue={value} aria-label={label} />
    </label>
  );
}

function readHs(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const [hue, saturation] = value;
  return typeof hue === 'number' && typeof saturation === 'number' ? [hue, saturation] : undefined;
}

export function LightDetail({ entity, commands }: { entity: HaEntityState; commands: LightCommands }) {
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
  // A white light has no current colour, so no swatch shows as chosen.
  const currentHs = isOn && COLOR_MODES.has(String(attributes?.color_mode ?? '')) ? readHs(attributes?.hs_color) : undefined;
  const effects = stringList(attributes?.effect_list);
  const effect = stringAttribute(attributes, 'effect');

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
                aria-pressed={matchesSwatch(currentHs, swatch.hs)}
                onClick={() => commands.onColor(swatch.hs)}
                aria-label={t('compact.detail.setColor', { color: t(swatch.key) })}
              />
            ))}
            <CustomColorInput
              value={currentHs ? hsToHex(currentHs) : '#ffffff'}
              label={t('detailExtras.customColor')}
              onPick={(hex) => {
                const hs = hexToHs(hex);
                if (hs) commands.onColor(hs);
              }}
            />
          </div>
        </DetailSection>
      ) : null}

      {effects.length > 0 && commands.onEffect ? (
        <ul className="cx-detail-list">
          <li className="cx-detail-list__row">
            <span className="cx-detail-list__label">{t('detailExtras.effect')}</span>
            <SelectField
              label={t('detailExtras.effect')}
              value={effect ?? ''}
              options={effects.map((name) => ({ value: name, label: name }))}
              onChange={(name) => {
                if (name) commands.onEffect?.(name);
              }}
            />
          </li>
        </ul>
      ) : null}
    </>
  );
}
