// Offered by the scan when Casa UI is already set up in this Home Assistant:
// the shared configuration it found (version, date, sections and cards) and
// the button that uses it, which ends the setup at once. Back is the way back
// to the connection.
import { Check, Layers3, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { SetupExistingConfigurationSummary } from '../../../../services/setupJourney';
import { SetupActionButton, SetupNotice, WizardActions, WizardShell } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function ExistingConfigurationStep({
  existing,
  onBack,
  onUse,
}: {
  existing: SetupExistingConfigurationSummary;
  onBack: () => void;
  onUse: () => void;
}) {
  const ot = useOnboardingTranslator();
  const { formatDate } = useI18n();
  const updatedLabel = formatDate(new Date(existing.updatedAt), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <WizardShell
      stepIndex={1}
      title={ot('existing.title')}
      description={ot('existing.description')}
      onBack={onBack}
    >
      <div className="onboarding-card overflow-hidden p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <span className="onboarding-choice-icon !h-12 !w-12 !rounded-full">
            <Layers3 size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[color:var(--ui-text-primary)]">{ot('existing.found')}</div>
            <div className="mt-1 text-xs leading-5 text-[color:var(--ui-text-secondary)]">
              {ot('existing.version', { revision: existing.revision, date: updatedLabel })}
            </div>
          </div>
          <span className="onboarding-pill shrink-0 gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[color:var(--ui-text-primary)]">
            <Check size={13} /> {ot('common.ready')}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="onboarding-card p-3.5">
            <div className="text-xl font-semibold text-[color:var(--ui-text-primary)]">{existing.sections}</div>
            <div className="mt-1 text-[11px] text-[color:var(--ui-text-secondary)]">{ot('existing.sections')}</div>
          </div>
          <div className="onboarding-card p-3.5">
            <div className="text-xl font-semibold text-[color:var(--ui-text-primary)]">{existing.widgets}</div>
            <div className="mt-1 text-[11px] text-[color:var(--ui-text-secondary)]">Card</div>
          </div>
        </div>

        <div className="mt-4">
          <SetupNotice icon={<ShieldCheck size={16} />} title={ot('existing.sync.title')}>
            {ot('existing.sync.description')}
          </SetupNotice>
        </div>
      </div>
      <WizardActions>
        <SetupActionButton onClick={onUse}>
          {ot('existing.use')}
        </SetupActionButton>
      </WizardActions>
    </WizardShell>
  );
}
