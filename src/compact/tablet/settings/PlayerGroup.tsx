// The "player" group of the wall tablet settings: whose music the screensaver
// shows, and the player under the baby monitor.
import { SegmentedControl, Switch, type SegmentedOption } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { WALL_TABLET_PLAYER_SCOPES, type WallTabletPlayerScope } from '../../../services/wallTabletSettings';
import type { WallTabletShell } from '../wallTabletShell';
import type { SettingsGroupProps } from './settingsGroupProps';
import { Group, Row } from './wallTabletSettingsUi';

const PLAYER_SCOPE_LABEL_KEYS: Record<WallTabletPlayerScope, TranslationKey> = {
  off: 'wallTablet.settings.screensaverPlayer.off',
  device: 'wallTablet.settings.screensaverPlayer.device',
  house: 'wallTablet.settings.screensaverPlayer.house',
};

export function PlayerGroup({ settings, update, shell }: SettingsGroupProps & { shell: WallTabletShell }) {
  const { t } = useI18n();
  const playerScopeOptions: SegmentedOption<WallTabletPlayerScope>[] = WALL_TABLET_PLAYER_SCOPES.map((scope) => ({
    value: scope,
    label: t(PLAYER_SCOPE_LABEL_KEYS[scope]),
  }));

  return (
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
  );
}
