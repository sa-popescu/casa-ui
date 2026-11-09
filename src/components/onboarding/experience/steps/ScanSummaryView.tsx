// What the scan found: the counts of entities, devices, rooms and
// unavailable entities, then the entities by group, and the way on to the
// layout step.
import type { OnboardingTranslationKey } from '../../../../i18n/onboardingTranslations';
import { groupLegacySetupDomains, listSetupEntityGroups } from '../../../../services/setupEntityGroups';
import type { SetupScanSummary } from '../../../../services/setupJourney';
import { SetupActionButton, WizardActions } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';
import { SETUP_GROUP_ICONS } from './setupGroupIcons';

export function ScanSummaryView({ summary, onContinue }: { summary: SetupScanSummary; onContinue: () => void }) {
  const ot = useOnboardingTranslator();
  const entityGroups = listSetupEntityGroups(summary.groups ?? groupLegacySetupDomains(summary.domains));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [ot('common.entities'), summary.entities],
          [ot('common.devices'), summary.devices],
          [ot('common.rooms'), summary.areas],
          [ot('scan.unavailable'), summary.unavailable],
        ].map(([label, value]) => <div key={label} className="onboarding-card min-w-0 p-3.5 sm:p-4"><div className="truncate text-2xl font-semibold tracking-[-0.035em] text-[color:var(--ui-text-primary)]">{value}</div><div className="mt-1 truncate text-[11px] text-[color:var(--ui-text-secondary)] sm:text-xs">{label}</div></div>)}
      </div>
      {entityGroups.length ? (
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{ot('scan.groups')}</h2>
            <span className="text-[11px] text-[color:var(--ui-text-secondary)]">{ot('scan.categories', { count: entityGroups.length })}</span>
          </div>
          <div className="onboarding-summary-groups glass-scrollbar grid gap-2 pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {entityGroups.map((group) => {
              const GroupIcon = SETUP_GROUP_ICONS[group.id];
              return (
                <div key={group.id} className="onboarding-card flex min-w-0 items-center gap-3 px-3.5 py-3">
                  <span className="onboarding-choice-icon !h-8 !w-8 !rounded-[0.7rem]">
                    <GroupIcon size={15} strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-[color:var(--ui-text-primary)]">{ot(`group.${group.id}` as OnboardingTranslationKey)}</span>
                  <span className="onboarding-pill min-w-8 shrink-0 px-2 py-1 text-[11px] font-semibold text-[color:var(--ui-text-primary)]">{group.count}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      <WizardActions><SetupActionButton onClick={onContinue}>{ot('common.continue')}</SetupActionButton></WizardActions>
    </>
  );
}
