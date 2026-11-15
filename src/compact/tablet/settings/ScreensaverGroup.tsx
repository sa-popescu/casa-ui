// The "screensaver" group of the wall tablet settings: after how long it
// comes, what it shows, and its quick buttons.
import { X } from 'lucide-react';
import { SegmentedControl, Switch, type SegmentedOption } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  WALL_TABLET_BACKDROPS,
  WALL_TABLET_IDLE_MINUTES,
  WALL_TABLET_MAX_QUICK_BUTTONS,
  WALL_TABLET_QUICK_DOMAINS,
  type WallTabletBackdrop,
  type WallTabletIdleMinutes,
} from '../../../services/wallTabletSettings';
import type { HaEntityStateMap } from '../../../types/ha';
import type { WallTabletShell } from '../wallTabletShell';
import { nameOf } from './entityNames';
import type { SettingsGroupProps } from './settingsGroupProps';
import { FIELD_CLASS, Group, Row } from './wallTabletSettingsUi';

const BACKDROP_KEYS: Record<WallTabletBackdrop, TranslationKey> = {
  photo: 'wallTablet.settings.backdrop.photo',
  weather: 'wallTablet.settings.backdrop.weather',
  plain: 'wallTablet.settings.backdrop.plain',
};

const QUICK_GROUP_KEYS: Record<(typeof WALL_TABLET_QUICK_DOMAINS)[number], TranslationKey> = {
  scene: 'wallTablet.settings.group.scenes',
  script: 'wallTablet.settings.group.scripts',
  light: 'wallTablet.settings.group.lights',
  switch: 'wallTablet.settings.group.switches',
};

export function ScreensaverGroup({
  settings,
  update,
  states,
  shell,
  fieldIds,
  quickCandidates,
}: SettingsGroupProps & {
  states: HaEntityStateMap;
  shell: WallTabletShell;
  fieldIds: { quick: string };
  // The entities a quick button can still be made of, by domain.
  quickCandidates: { domain: (typeof WALL_TABLET_QUICK_DOMAINS)[number]; ids: string[] }[];
}) {
  const { t } = useI18n();
  const idleOptions: SegmentedOption<string>[] = WALL_TABLET_IDLE_MINUTES.map((minutes) => ({
    value: String(minutes),
    label: t('wallTablet.settings.idleValue', { count: minutes }),
  }));
  const canAddQuick = settings.quickEntityIds.length < WALL_TABLET_MAX_QUICK_BUTTONS;

  return (
    <Group title={t('wallTablet.settings.section.screensaver')}>
      <Row
        stacked
        title={t('wallTablet.settings.idle')}
        description={t('wallTablet.settings.idleHint')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.idle')}
            options={idleOptions}
            value={String(settings.idleMinutes)}
            onChange={(value) => update({ idleMinutes: Number(value) as WallTabletIdleMinutes })}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.showDate')}
        control={
          <Switch
            checked={settings.showDate}
            onChange={(showDate) => update({ showDate })}
            label={t('wallTablet.settings.showDate')}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.showWeather')}
        control={
          <Switch
            checked={settings.showWeather}
            onChange={(showWeather) => update({ showWeather })}
            label={t('wallTablet.settings.showWeather')}
          />
        }
      />
      <Row
        stacked
        title={t('wallTablet.settings.backdrop')}
        description={t('wallTablet.settings.backdropHint')}
        control={
          <SegmentedControl
            label={t('wallTablet.settings.backdrop')}
            options={WALL_TABLET_BACKDROPS.map((value) => ({ value, label: t(BACKDROP_KEYS[value]) }))}
            value={settings.backdrop}
            onChange={(backdrop) => update({ backdrop })}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.showIndoor')}
        control={
          <Switch
            checked={settings.showIndoor}
            onChange={(showIndoor) => update({ showIndoor })}
            label={t('wallTablet.settings.showIndoor')}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.showFamily')}
        description={t('wallTablet.settings.showFamilyHint')}
        control={
          <Switch
            checked={settings.showFamily}
            onChange={(showFamily) => update({ showFamily })}
            label={t('wallTablet.settings.showFamily')}
          />
        }
      />
      <Row
        title={t('wallTablet.settings.showAttention')}
        control={
          <Switch
            checked={settings.showAttention}
            onChange={(showAttention) => update({ showAttention })}
            label={t('wallTablet.settings.showAttention')}
          />
        }
      />
      {shell.isBabyMonitorAvailable ? (
        <Row
          title={t('wallTablet.settings.showBaby')}
          description={t('wallTablet.settings.showBabyHint')}
          control={
            <Switch
              checked={settings.showBabyButton}
              onChange={(showBabyButton) => update({ showBabyButton })}
              label={t('wallTablet.settings.showBaby')}
            />
          }
        />
      ) : null}
      <Row
        stacked
        labelId={fieldIds.quick}
        title={t('wallTablet.settings.quick')}
        description={t('wallTablet.settings.quickHint', { count: WALL_TABLET_MAX_QUICK_BUTTONS })}
        control={
          <div className="grid gap-2">
            {settings.quickEntityIds.length > 0 ? (
              <ul className="grid gap-2" aria-labelledby={fieldIds.quick}>
                {settings.quickEntityIds.map((entityId) => {
                  const name = nameOf(entityId, states[entityId]);
                  return (
                    <li
                      key={entityId}
                      className="flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] pl-3"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
                      <button
                        type="button"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[color:var(--ui-text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)]"
                        aria-label={t('wallTablet.settings.quickRemove', { name })}
                        onClick={() =>
                          update({ quickEntityIds: settings.quickEntityIds.filter((id) => id !== entityId) })
                        }
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {canAddQuick ? (
              <select
                className={FIELD_CLASS}
                aria-label={t('wallTablet.settings.quickAdd')}
                value=""
                onChange={(event) => {
                  const entityId = event.target.value;
                  if (entityId) update({ quickEntityIds: [...settings.quickEntityIds, entityId] });
                }}
              >
                <option value="">{t('wallTablet.settings.quickAdd')}</option>
                {quickCandidates.map((group) => (
                  <optgroup key={group.domain} label={t(QUICK_GROUP_KEYS[group.domain])}>
                    {group.ids.map((entityId) => (
                      <option key={entityId} value={entityId}>
                        {nameOf(entityId, states[entityId])}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <p className="text-xs text-[color:var(--ui-text-secondary)]">
                {t('wallTablet.settings.quickFull', { count: WALL_TABLET_MAX_QUICK_BUTTONS })}
              </p>
            )}
          </div>
        }
      />
    </Group>
  );
}
