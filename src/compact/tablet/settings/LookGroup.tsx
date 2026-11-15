// The "look" group of the wall tablet settings: the screensaver's layout, the
// size of its clock and weather, the shade behind the clock, its movement.
import { SegmentedControl, Switch, type SegmentedOption } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  WALL_TABLET_CLOCK_SHADES,
  WALL_TABLET_SIZES,
  type WallTabletClockShade,
  type WallTabletLayout,
  type WallTabletSize,
} from '../../../services/wallTabletSettings';
import type { SettingsGroupProps } from './settingsGroupProps';
import { Group, Row } from './wallTabletSettingsUi';

const SIZE_LABEL_KEYS: Record<WallTabletSize, TranslationKey> = {
  medium: 'wallTablet.settings.size.medium',
  large: 'wallTablet.settings.size.large',
  huge: 'wallTablet.settings.size.huge',
};

const SHADE_LABEL_KEYS: Record<WallTabletClockShade, TranslationKey> = {
  off: 'wallTablet.settings.clockShade.off',
  soft: 'wallTablet.settings.clockShade.soft',
  strong: 'wallTablet.settings.clockShade.strong',
};

export function LookGroup({ settings, update }: SettingsGroupProps) {
  const { t } = useI18n();
  const layoutOptions: SegmentedOption<WallTabletLayout>[] = [
    { value: 'side', label: t('wallTablet.settings.layout.side') },
    { value: 'stacked', label: t('wallTablet.settings.layout.stacked') },
  ];
  const sizeOptions: SegmentedOption<WallTabletSize>[] = WALL_TABLET_SIZES.map((size) => ({
    value: size,
    label: t(SIZE_LABEL_KEYS[size]),
  }));
  const shadeOptions: SegmentedOption<WallTabletClockShade>[] = WALL_TABLET_CLOCK_SHADES.map((shade) => ({
    value: shade,
    label: t(SHADE_LABEL_KEYS[shade]),
  }));

  return (
    <Group title={t('wallTablet.settings.section.look')}>
      <Row
        stacked
        title={t('wallTablet.settings.layout')}
        description={t('wallTablet.settings.layoutHint')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.layout')}
            options={layoutOptions}
            value={settings.layout}
            onChange={(layout) => update({ layout })}
          />
        }
      />
      <Row
        stacked
        title={t('wallTablet.settings.clockSize')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.clockSize')}
            options={sizeOptions}
            value={settings.clockSize}
            onChange={(clockSize) => update({ clockSize })}
          />
        }
      />
      <Row
        stacked
        title={t('wallTablet.settings.weatherSize')}
        description={settings.showWeather ? undefined : t('wallTablet.settings.weatherSizeHidden')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.weatherSize')}
            options={sizeOptions}
            value={settings.weatherSize}
            onChange={(weatherSize) => update({ weatherSize })}
          />
        }
      />
      <Row
        stacked
        title={t('wallTablet.settings.clockShade')}
        description={t(settings.backdrop !== 'plain' ? 'wallTablet.settings.clockShadeHint' : 'wallTablet.settings.clockShadeHidden')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.clockShade')}
            options={shadeOptions}
            value={settings.clockShade}
            onChange={(clockShade) => update({ clockShade })}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.movement')}
        description={t('wallTablet.settings.movementHint')}
        control={
          <Switch
            checked={settings.movement}
            onChange={(movement) => update({ movement })}
            label={t('wallTablet.settings.movement')}
          />
        }
      />
    </Group>
  );
}
