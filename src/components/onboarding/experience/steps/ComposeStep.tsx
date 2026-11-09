// The layout step: the starting layout Casa UI builds, chosen, beside the
// automatic composition that is not available yet.
import { Check, Layers3, WandSparkles } from 'lucide-react';
import { SetupActionButton, WizardActions, WizardShell } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function ComposeStep({ onBack, onContinue }: { onBack: () => void; onContinue: () => void }) {
  const ot = useOnboardingTranslator();
  return (
    <WizardShell stepIndex={2} title={ot('compose.title')} description={ot('compose.description')} onBack={onBack}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="onboarding-choice-card onboarding-choice-card-active"><span className="onboarding-choice-icon"><Layers3 size={18} /></span><div className="mt-5 font-semibold text-[color:var(--ui-text-primary)]">{ot('compose.initial')}</div><div className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{ot('compose.initialDescription')}</div><div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[color:rgb(var(--ui-accent-rgb))]"><Check size={14} /> {ot('compose.selected')}</div></div>
        <div aria-disabled="true" className="onboarding-choice-card opacity-60"><span className="onboarding-step-chip absolute right-4 top-4">{ot('compose.soon')}</span><span className="onboarding-choice-icon"><WandSparkles size={18} /></span><div className="mt-5 font-semibold text-[color:var(--ui-text-primary)]">{ot('compose.auto')}</div><div className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{ot('compose.autoDescription')}</div></div>
      </div>
      <WizardActions><SetupActionButton onClick={onContinue}>{ot('common.continue')}</SetupActionButton></WizardActions>
    </WizardShell>
  );
}
