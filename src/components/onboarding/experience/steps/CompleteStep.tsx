// The last step: the setup is done, with the button that opens the home.
import { Check } from 'lucide-react';
import { SetupActionButton, WizardActions, WizardShell } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function CompleteStep({ onOpenHome }: { onOpenHome: () => void }) {
  const ot = useOnboardingTranslator();
  return (
    <WizardShell stepIndex={4} stepLabel={ot('complete.label')} title={ot('complete.title')} description={ot('complete.description')} compact>
      <div className="onboarding-card flex flex-col items-center px-5 py-8 text-center"><span className="flex h-20 w-20 items-center justify-center rounded-full border border-emerald-200/24 bg-emerald-400/14 text-emerald-100 shadow-[0_20px_70px_rgba(16,185,129,0.18)]"><Check size={34} /></span><div className="mt-6 text-lg font-semibold text-[color:var(--ui-text-primary)]">{ot('complete.connected')}</div><div className="mt-2 max-w-sm text-sm leading-6 text-[color:var(--ui-text-secondary)]">{ot('complete.builder')}</div></div>
      <WizardActions><SetupActionButton onClick={onOpenHome}>{ot('complete.open')}</SetupActionButton></WizardActions>
    </WizardShell>
  );
}
