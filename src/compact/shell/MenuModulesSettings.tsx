import { useId } from 'react';
import { Switch } from '../../components/compact';
import { resolveDashboardNavigationEntries } from '../../components/dashboard/dashboardNavigation';
import { useI18n } from '../../i18n/I18nProvider';
import { OPTIONAL_MENU_MODULES, setMenuModuleHidden, useHiddenMenuModules, type OptionalMenuModule } from '../../services/menuModules';

type RouteModule = Exclude<OptionalMenuModule, 'tv'>;
const ROUTE_MODULES = OPTIONAL_MENU_MODULES.filter((id): id is RouteModule => id !== 'tv');

/**
 * Settings › Appearance: which optional parts of the app show in the menu on
 * this device. A part that is switched off stays reachable by its address and
 * keeps its data; it is only left out of the menu.
 */
export function MenuModulesSettings() {
  const { t } = useI18n();
  const hidden = useHiddenMenuModules();
  const titleId = useId();
  const routeLabels = resolveDashboardNavigationEntries([], ROUTE_MODULES, t).map((entry) => entry.label);
  const modules: { id: OptionalMenuModule; label: string }[] = [
    { id: 'tv', label: t('compact.tv.title') },
    ...ROUTE_MODULES.map((id, index) => ({ id, label: routeLabels[index] ?? id })),
  ];

  return (
    <section className="mt-6" aria-labelledby={titleId} data-testid="menu-modules-settings">
      <h2 id={titleId} className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">
        {t('menuModules.title')}
      </h2>
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {modules.map((module) => (
          <li key={module.id} className="flex min-h-14 items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-medium text-[color:var(--ui-text-primary)]">{module.label}</span>
            <Switch
              checked={!hidden.has(module.id)}
              onChange={(shown) => setMenuModuleHidden(module.id, !shown)}
              label={t('menuModules.show', { name: module.label })}
            />
          </li>
        ))}
      </ul>
      <p className="mt-2 px-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('menuModules.hint')}</p>
    </section>
  );
}
