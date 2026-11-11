// The "night" group of the wall tablet settings: when the screen goes dark,
// by the clock or by the sun.
import { SegmentedControl, type SegmentedOption } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { isClockTime, type WallTabletNightMode } from '../../../services/wallTabletSettings';
import type { HaEntityStateMap } from '../../../types/ha';
import type { SettingsGroupProps } from './settingsGroupProps';
import { FIELD_CLASS, Group, Row } from './wallTabletSettingsUi';

export function NightGroup({
  settings,
  update,
  states,
  fieldIds,
}: SettingsGroupProps & { states: HaEntityStateMap; fieldIds: { from: string; to: string } }) {
  const { t } = useI18n();
  const nightOptions: SegmentedOption<WallTabletNightMode>[] = [
    { value: 'off', label: t('wallTablet.settings.night.off') },
    { value: 'window', label: t('wallTablet.settings.night.window') },
    { value: 'sun', label: t('wallTablet.settings.night.sun') },
  ];
  const hasSun = Boolean(states['sun.sun']);

  return (
    <Group title={t('wallTablet.settings.section.night')}>
      <Row
        stacked
        title={t('wallTablet.settings.nightMode')}
        description={t('wallTablet.settings.nightHint')}
        control={
          <div className="grid gap-3">
            <SegmentedControl
              label={t('wallTablet.settings.nightMode')}
              options={nightOptions}
              value={settings.nightMode}
              onChange={(nightMode) => update({ nightMode })}
            />
            {settings.nightMode === 'window' ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-xs text-[color:var(--ui-text-secondary)]" htmlFor={fieldIds.from}>
                  {t('wallTablet.settings.nightFrom')}
                  <input
                    id={fieldIds.from}
                    type="time"
                    className={FIELD_CLASS}
                    value={settings.nightStart}
                    onChange={(event) => {
                      if (isClockTime(event.target.value)) update({ nightStart: event.target.value });
                    }}
                  />
                </label>
                <label className="grid gap-1 text-xs text-[color:var(--ui-text-secondary)]" htmlFor={fieldIds.to}>
                  {t('wallTablet.settings.nightTo')}
                  <input
                    id={fieldIds.to}
                    type="time"
                    className={FIELD_CLASS}
                    value={settings.nightEnd}
                    onChange={(event) => {
                      if (isClockTime(event.target.value)) update({ nightEnd: event.target.value });
                    }}
                  />
                </label>
              </div>
            ) : null}
            {settings.nightMode === 'sun' && !hasSun ? (
              <p className="text-xs text-[color:var(--ui-warning)]">{t('wallTablet.settings.nightSunMissing')}</p>
            ) : null}
          </div>
        }
      />
    </Group>
  );
}
