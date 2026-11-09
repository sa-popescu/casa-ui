// The address step, on a page of its own only: the Home Assistant address and
// the button that starts the sign-in. It sits in the wizard during the first
// setup, and in the reconnection shell when a finished setup is opened to
// sign in again. The sign-in itself is in useOnboardingSignIn.
import { LockKeyhole, Server, ShieldCheck } from 'lucide-react';
import {
  ReconnectShell,
  SetupActionButton,
  SetupNotice,
  WizardActions,
  WizardShell,
} from '../../OnboardingGlass';
import { useOnboardingTranslator } from '../../useOnboardingTranslator';

export function ConnectionStep({
  hassUrl,
  error,
  forceConfiguration,
  onHassUrlChange,
  onStartSignIn,
  onBack,
}: {
  hassUrl: string;
  error: string | null;
  forceConfiguration: boolean;
  onHassUrlChange: (value: string) => void;
  onStartSignIn: () => void;
  onBack: () => void;
}) {
  const ot = useOnboardingTranslator();
  const connectionContent = (
    <>
      <label htmlFor="onboarding-ha-url" className="block text-xs font-semibold text-[color:var(--ui-text-secondary)]">{ot('connection.serverAddress')}</label>
      <div className="onboarding-input-shell mt-2">
        <Server size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-secondary)]" />
        <input
          id="onboarding-ha-url"
          value={hassUrl}
          onChange={(event) => onHassUrlChange(event.target.value)}
          className="onboarding-input pl-11 pr-4 text-sm"
          placeholder="http://homeassistant.local:8123"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      {error ? (
        <div className="mt-3">
          <SetupNotice icon={<LockKeyhole size={15} />} tone="danger">{error}</SetupNotice>
        </div>
      ) : null}
      <div className="mt-4">
        <SetupNotice icon={<ShieldCheck size={16} />} title={ot('connection.secure.title')}>
          {ot('connection.secure.description')}
        </SetupNotice>
      </div>
      <WizardActions>
        <SetupActionButton onClick={onStartSignIn}>{forceConfiguration ? ot('connection.signInAgain') : ot('connection.continueHa')}</SetupActionButton>
      </WizardActions>
    </>
  );
  if (forceConfiguration) {
    return (
      <ReconnectShell
        title={ot('connection.reconnect.title')}
        description={ot('connection.reconnect.description')}
        onBack={onBack}
      >
        {connectionContent}
      </ReconnectShell>
    );
  }
  return (
    <WizardShell
      stepIndex={0}
      title={ot('connection.connect.title')}
      description={ot('connection.connect.description')}
      onBack={onBack}
    >
      {connectionContent}
    </WizardShell>
  );
}
