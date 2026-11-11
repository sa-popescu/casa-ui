// The "pages" group of a device's page: the pages it can be sent to.
import { useI18n } from '../../../i18n/I18nProvider';
import { BABY_MONITOR_ROUTE } from '../../../navigation/standaloneRoutes';
import { RADIO_ROUTE } from '../../media/mediaTabRoute';
import { useWallTabletShell } from '../../tablet/wallTabletShell';
import { Group } from '../deviceSettingsUi';
import type { CommandSender } from './commandSender';

// Where "open a page" can send a device.
const PAGES = [
  { route: '/home', label: 'devices.page.home' },
  { route: '/rooms', label: 'devices.page.rooms' },
  { route: '/media', label: 'devices.page.media' },
  { route: RADIO_ROUTE, label: 'devices.page.radio' },
  { route: '/security', label: 'devices.page.security' },
  { route: '/consumi', label: 'devices.page.consumption' },
] as const;

export function PagesGroup({ onCommand }: { onCommand: CommandSender }) {
  const { t } = useI18n();
  const shell = useWallTabletShell();
  return (
    <Group title={t('devices.section.pages')}>
      <li className="flex flex-wrap items-center gap-2 px-4 py-3">
        {PAGES.map((page) => (
          <button key={page.route} type="button" className="ui-button" onClick={() => onCommand({ command: 'navigate', route: page.route })}>
            {t(page.label)}
          </button>
        ))}
        {shell.isBabyMonitorAvailable ? (
          <button type="button" className="ui-button" onClick={() => onCommand({ command: 'navigate', route: BABY_MONITOR_ROUTE })}>
            {t('compact.nav.babyLive')}
          </button>
        ) : null}
      </li>
    </Group>
  );
}
