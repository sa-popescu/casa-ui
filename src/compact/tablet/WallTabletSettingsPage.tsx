import { useId, useMemo, type ReactNode } from 'react';
import { PencilLine, X } from 'lucide-react';
import { SegmentedControl, Switch, type SegmentedOption } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import {
  isClockTime,
  useWallTabletSettings,
  WALL_TABLET_CLOCK_SHADES,
  WALL_TABLET_IDLE_MINUTES,
  WALL_TABLET_MAX_QUICK_BUTTONS,
  WALL_TABLET_PLAYER_SCOPES,
  WALL_TABLET_QUICK_DOMAINS,
  WALL_TABLET_SIZES,
  type WallTabletClockShade,
  type WallTabletIdleMinutes,
  type WallTabletLayout,
  type WallTabletNightMode,
  type WallTabletPlayerScope,
  type WallTabletSize,
} from '../../services/wallTabletSettings';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import { useWallTabletShell } from './wallTabletShell';
import './tablet.css';

// Binary sensors that mean "someone is here".
const WAKE_SENSOR_CLASSES = new Set(['motion', 'occupancy', 'presence']);

const QUICK_GROUP_KEYS: Record<(typeof WALL_TABLET_QUICK_DOMAINS)[number], TranslationKey> = {
  scene: 'wallTablet.settings.group.scenes',
  script: 'wallTablet.settings.group.scripts',
  light: 'wallTablet.settings.group.lights',
  switch: 'wallTablet.settings.group.switches',
};

const SIZE_LABEL_KEYS: Record<WallTabletSize, TranslationKey> = {
  medium: 'wallTablet.settings.size.medium',
  large: 'wallTablet.settings.size.large',
  huge: 'wallTablet.settings.size.huge',
};

const PLAYER_SCOPE_LABEL_KEYS: Record<WallTabletPlayerScope, TranslationKey> = {
  off: 'wallTablet.settings.screensaverPlayer.off',
  device: 'wallTablet.settings.screensaverPlayer.device',
  house: 'wallTablet.settings.screensaverPlayer.house',
};

const SHADE_LABEL_KEYS: Record<WallTabletClockShade, TranslationKey> = {
  off: 'wallTablet.settings.clockShade.off',
  soft: 'wallTablet.settings.clockShade.soft',
  strong: 'wallTablet.settings.clockShade.strong',
};

function nameOf(entityId: string, entity: HaEntityState | undefined) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

function byName(states: HaEntityStateMap) {
  return (left: string, right: string) => nameOf(left, states[left]).localeCompare(nameOf(right, states[right]));
}

// One group of settings on a solid surface, under a small heading (the first
// one, right under the page title, needs none).
function Group({ title, children }: { title?: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className="mb-6">
      {title ? (
        <h2
          id={headingId}
          className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]"
        >
          {title}
        </h2>
      ) : null}
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {children}
      </ul>
    </section>
  );
}

// A setting: its name and what it does on the left, the control on the right,
// or under it when the control needs the width.
function Row({
  title,
  description,
  control,
  stacked = false,
  labelId,
}: {
  title: string;
  description?: string;
  control: ReactNode;
  stacked?: boolean;
  labelId?: string;
}) {
  return (
    <li className={`flex min-h-14 gap-3 px-4 py-3 ${stacked ? 'flex-col' : 'items-center'}`}>
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block text-sm font-medium text-[color:var(--ui-text-primary)]">
          {title}
        </span>
        {description ? (
          <span className="mt-0.5 block text-xs leading-5 text-[color:var(--ui-text-secondary)]">{description}</span>
        ) : null}
      </span>
      <span className={stacked ? 'block w-full' : 'flex shrink-0 items-center'}>{control}</span>
    </li>
  );
}

const FIELD_CLASS = 'ui-input h-11 min-w-0 rounded-xl px-3 text-sm';

/**
 * Settings › Wall tablet mode: everything this one device does when it hangs
 * on a wall. Stored on the device only (services/wallTabletSettings.ts).
 */
export function WallTabletSettingsPage({ states }: { states: HaEntityStateMap }) {
  const { t } = useI18n();
  const [settings, update] = useWallTabletSettings();
  const shell = useWallTabletShell();
  const fieldIds = { from: useId(), to: useId(), motion: useId(), quick: useId() };

  const wakeSensors = useMemo(() => {
    const ids = Object.keys(states).filter((entityId) => {
      if (!entityId.startsWith('binary_sensor.')) return false;
      const deviceClass = states[entityId]?.rawAttributes?.device_class;
      return typeof deviceClass === 'string' && WAKE_SENSOR_CLASSES.has(deviceClass);
    });
    // A chosen sensor that lost its class, or is not loaded yet, stays listed.
    if (settings.motionEntityId && !ids.includes(settings.motionEntityId)) ids.push(settings.motionEntityId);
    return ids.sort(byName(states));
  }, [settings.motionEntityId, states]);

  const quickCandidates = useMemo(
    () =>
      WALL_TABLET_QUICK_DOMAINS.map((domain) => ({
        domain,
        ids: Object.keys(states)
          .filter((entityId) => entityId.startsWith(`${domain}.`) && !settings.quickEntityIds.includes(entityId))
          .sort(byName(states)),
      })).filter((group) => group.ids.length > 0),
    [settings.quickEntityIds, states],
  );

  const idleOptions: SegmentedOption<string>[] = WALL_TABLET_IDLE_MINUTES.map((minutes) => ({
    value: String(minutes),
    label: t('wallTablet.settings.idleValue', { count: minutes }),
  }));
  const nightOptions: SegmentedOption<WallTabletNightMode>[] = [
    { value: 'off', label: t('wallTablet.settings.night.off') },
    { value: 'window', label: t('wallTablet.settings.night.window') },
    { value: 'sun', label: t('wallTablet.settings.night.sun') },
  ];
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
  const playerScopeOptions: SegmentedOption<WallTabletPlayerScope>[] = WALL_TABLET_PLAYER_SCOPES.map((scope) => ({
    value: scope,
    label: t(PLAYER_SCOPE_LABEL_KEYS[scope]),
  }));
  const hasSun = Boolean(states['sun.sun']);
  const canAddQuick = settings.quickEntityIds.length < WALL_TABLET_MAX_QUICK_BUTTONS;

  return (
    <div className="max-w-2xl" data-testid="wall-tablet-settings">
      <Group>
        <Row
          title={t('wallTablet.settings.enable')}
          description={t('wallTablet.settings.enableHint')}
          control={
            <Switch
              checked={settings.enabled}
              onChange={(enabled) => update({ enabled })}
              label={t('wallTablet.settings.enable')}
            />
          }
        />
      </Group>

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
          title={t('wallTablet.settings.showPhoto')}
          description={t('wallTablet.settings.showPhotoHint')}
          control={
            <Switch
              checked={settings.showPhoto}
              onChange={(showPhoto) => update({ showPhoto })}
              label={t('wallTablet.settings.showPhoto')}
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
          description={t(settings.showPhoto ? 'wallTablet.settings.clockShadeHint' : 'wallTablet.settings.clockShadeHidden')}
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

      <Group title={t('wallTablet.settings.section.player')}>
        <Row
          stacked
          title={t('wallTablet.settings.screensaverPlayer')}
          description={t('wallTablet.settings.screensaverPlayerHint')}
          control={
            <SegmentedControl
              label={t('wallTablet.settings.screensaverPlayer')}
              options={playerScopeOptions}
              value={settings.screensaverPlayer}
              onChange={(screensaverPlayer) => update({ screensaverPlayer })}
            />
          }
        />
        {shell.isBabyMonitorAvailable ? (
          <Row
            title={t('wallTablet.settings.babyPlayer')}
            description={t('wallTablet.settings.babyPlayerHint')}
            control={
              <Switch
                checked={settings.babyMonitorPlayer}
                onChange={(babyMonitorPlayer) => update({ babyMonitorPlayer })}
                label={t('wallTablet.settings.babyPlayer')}
              />
            }
          />
        ) : null}
      </Group>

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

      <Group title={t('wallTablet.settings.section.wake')}>
        <Row
          stacked
          labelId={fieldIds.motion}
          title={t('wallTablet.settings.motion')}
          description={t('wallTablet.settings.motionHint')}
          control={
            <select
              className={`${FIELD_CLASS} w-full`}
              aria-labelledby={fieldIds.motion}
              value={settings.motionEntityId ?? ''}
              onChange={(event) => update({ motionEntityId: event.target.value || null })}
            >
              <option value="">{t('wallTablet.settings.none')}</option>
              {wakeSensors.map((entityId) => (
                <option key={entityId} value={entityId}>
                  {nameOf(entityId, states[entityId])}
                </option>
              ))}
            </select>
          }
        />
      </Group>

      <Group title={t('wallTablet.settings.section.touch')}>
        <Row
          title={t('wallTablet.settings.largeTiles')}
          description={t('wallTablet.settings.largeTilesHint')}
          control={
            <Switch
              checked={settings.largeTiles}
              onChange={(largeTiles) => update({ largeTiles })}
              label={t('wallTablet.settings.largeTiles')}
            />
          }
        />
        {shell.canEditHome ? (
          <Row
            title={t('wallTablet.settings.editHome')}
            description={t('wallTablet.settings.editHint')}
            control={
              <button type="button" className="ui-button" onClick={shell.requestEditHome}>
                <PencilLine size={15} aria-hidden="true" />
                {t('compact.edit.enter')}
              </button>
            }
          />
        ) : null}
      </Group>

      <p className="mt-3 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
        {t('settings.hub.thisDeviceOnly')} {t('wallTablet.settings.cacheNote')}
      </p>
    </div>
  );
}

export default WallTabletSettingsPage;
