// The wizard's first screen: what Casa UI is, the button that starts the
// setup, and a preview of a finished home screen beside it.
import { CloudSun, DoorClosed, Lightbulb, ShieldCheck, Sparkles } from 'lucide-react';
import { SetupActionButton, SetupBackdrop } from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function WelcomeStep({ onContinue }: { onContinue: () => void }) {
  const ot = useOnboardingTranslator();
  return (
    <SetupBackdrop>
      <section className="onboarding-window grid w-full max-w-6xl !min-h-0 gap-0 lg:grid-cols-[0.88fr_1.12fr]">
        <div className="flex flex-col justify-center p-6 sm:p-9 lg:p-12">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:rgb(var(--ui-accent-rgb))]">
            {ot('welcome.eyebrow')}
          </p>
          <h1 className="mt-4 text-[clamp(2.45rem,7vw,4.5rem)] font-semibold leading-[0.94] tracking-[-0.06em] text-[color:var(--ui-text-primary)]">
            {ot('welcome.title').split('\n').map((line, index) => <span key={line}>{index > 0 ? <br /> : null}{line}</span>)}
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-6 text-[color:var(--ui-text-secondary)] sm:text-base sm:leading-7">
            {ot('welcome.description')}
          </p>
          <div className="mt-8 max-w-xs sm:max-w-none">
            <SetupActionButton onClick={onContinue}>{ot('welcome.start')}</SetupActionButton>
          </div>
        </div>

        <div className="border-t border-[color:var(--ui-border)] p-3 sm:p-6 lg:border-l lg:border-t-0 lg:p-8">
          <div className="onboarding-card relative h-full min-h-[310px] overflow-hidden p-4 sm:min-h-[420px] sm:p-5">
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_70%_12%,rgb(var(--ui-accent-rgb)/0.16),transparent_35%),radial-gradient(circle_at_16%_90%,rgb(var(--ui-accent-secondary-rgb)/0.12),transparent_38%)]" />
            <div className="relative flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[color:var(--ui-text-secondary)]">{ot('welcome.preview.greeting')}</div>
                <div className="mt-0.5 truncate text-xl font-semibold tracking-[-0.035em] text-[color:var(--ui-text-primary)] sm:text-2xl">{ot('welcome.preview.ready')}</div>
              </div>
              <div className="onboarding-pill shrink-0 gap-2 px-3 py-2 text-xs font-semibold text-[color:var(--ui-text-primary)]"><CloudSun size={15} /> 22°</div>
            </div>

            <div className="relative mt-6 flex gap-2 overflow-hidden">
              {[ot('welcome.preview.arrival'), ot('welcome.preview.relax'), ot('welcome.preview.night')].map((scene, index) => (
                <div key={scene} className="onboarding-pill min-w-0 flex-1 gap-1.5 px-2.5 py-2 text-[11px] font-medium text-[color:var(--ui-text-primary)]">
                  <Sparkles size={12} style={{ color: `rgb(var(--ui-accent-rgb${index === 2 ? '-2' : ''}))` }} />
                  <span className="truncate">{scene}</span>
                </div>
              ))}
            </div>

            <div className="relative mt-4 grid grid-cols-2 gap-2.5 sm:gap-3">
              {[
                { title: ot('welcome.preview.lights'), value: ot('welcome.preview.lightsValue'), icon: Lightbulb, tone: 'rgb(61 90 254 / 0.3)' },
                { title: ot('welcome.preview.door'), value: ot('welcome.preview.closed'), icon: DoorClosed, tone: 'rgb(45 212 191 / 0.22)' },
                { title: ot('welcome.preview.temperature'), value: '21.5°', icon: CloudSun, tone: 'rgb(251 146 60 / 0.28)' },
                { title: ot('welcome.preview.security'), value: ot('welcome.preview.protected'), icon: ShieldCheck, tone: 'rgb(52 211 153 / 0.22)' },
              ].map(({ title, value, icon: Icon, tone }) => (
                <div key={title} className="onboarding-card min-h-[92px] p-3 sm:min-h-[118px] sm:p-4" style={{ background: `linear-gradient(145deg, ${tone}, var(--ui-surface-glass-soft))` }}>
                  <span className="onboarding-choice-icon !h-8 !w-8 !rounded-full"><Icon size={15} /></span>
                  <div className="mt-3 truncate text-xs font-semibold text-[color:var(--ui-text-primary)] sm:mt-5 sm:text-sm">{title}</div>
                  <div className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-secondary)] sm:text-xs">{value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </SetupBackdrop>
  );
}
