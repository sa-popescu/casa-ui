import { useId, useMemo } from 'react';
import { PencilLine } from 'lucide-react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useWallTabletSettings, WALL_TABLET_QUICK_DOMAINS } from '../../services/wallTabletSettings';
import type { HaEntityStateMap } from '../../types/ha';
import { byName, nameOf } from './settings/entityNames';
import { LookGroup } from './settings/LookGroup';
import { NightGroup } from './settings/NightGroup';
import { PlayerGroup } from './settings/PlayerGroup';
import { ScreensaverGroup } from './settings/ScreensaverGroup';
import { FIELD_CLASS, Group, Row } from './settings/wallTabletSettingsUi';
import { useWallTabletShell } from './wallTabletShell';
import './tablet.css';

// Binary sensors that mean "someone is here".
const WAKE_SENSOR_CLASSES = new Set(['motion', 'occupancy', 'presence']);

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

      <ScreensaverGroup
        settings={settings}
        update={update}
        states={states}
        shell={shell}
        fieldIds={fieldIds}
        quickCandidates={quickCandidates}
      />

      <LookGroup settings={settings} update={update} />

      <PlayerGroup settings={settings} update={update} shell={shell} />

      <NightGroup settings={settings} update={update} states={states} fieldIds={fieldIds} />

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
