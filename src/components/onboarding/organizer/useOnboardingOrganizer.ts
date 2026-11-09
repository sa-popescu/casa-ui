// The organizer's state, put together: the tab shown and the moves between
// tabs, the drafts read from Home Assistant, the entity list, the options of
// the floor and room pickers, what changed and the save. OnboardingOrganizer
// lays out what this returns.
import { useMemo, useState } from 'react';
import type { GlassDropdownOption } from '../../ui/GlassDropdown';
import { useOnboardingTranslator } from '../useOnboardingTranslator';
import { collectOrganizerChanges, ORGANIZER_STEPS, type OrganizerStep } from './organizerModel';
import type { CallApi } from './organizerRequests';
import { useOrganizerDrafts } from './useOrganizerDrafts';
import { useOrganizerEntityList } from './useOrganizerEntityList';
import { useOrganizerSave } from './useOrganizerSave';

export type OnboardingOrganizerProps = {
  callApi: CallApi;
  canManage: boolean;
  onBack: () => void;
  onComplete: () => void;
  onReconnect: () => void;
};

export function useOnboardingOrganizer({
  callApi,
  canManage,
  onBack,
  onComplete,
}: Omit<OnboardingOrganizerProps, 'onReconnect'>) {
  const ot = useOnboardingTranslator();
  const [step, setStep] = useState<OrganizerStep>('floors');
  const drafts = useOrganizerDrafts({ callApi, canManage, ot });
  const { floors, rooms, entities } = drafts;
  const entityList = useOrganizerEntityList(entities);

  const floorOptions = useMemo<GlassDropdownOption[]>(
    () => [
      { id: '', name: ot('organizer.noFloor') },
      ...floors.map((floor) => ({ id: floor.key, name: floor.name.trim() || ot('organizer.unnamedFloor') })),
    ],
    [floors, ot],
  );
  const roomOptions = useMemo<GlassDropdownOption[]>(
    () => [
      { id: '', name: ot('organizer.noRoom') },
      ...rooms.map((room) => ({ id: room.key, name: room.name.trim() || ot('organizer.unnamedRoom') })),
    ],
    [rooms, ot],
  );

  const changes = collectOrganizerChanges(floors, rooms, entities);
  const save = useOrganizerSave({
    callApi,
    canManage,
    floors,
    rooms,
    changes,
    setStep,
    loadOrganization: drafts.loadOrganization,
    onComplete,
    ot,
  });

  const currentStepIndex = ORGANIZER_STEPS.indexOf(step);
  const goPrevious = () => {
    const previousStep = ORGANIZER_STEPS[currentStepIndex - 1];
    if (currentStepIndex <= 0 || !previousStep) {
      onBack();
      return;
    }
    setStep(previousStep);
  };
  const goNext = () => {
    const nextStep = ORGANIZER_STEPS[Math.min(ORGANIZER_STEPS.length - 1, currentStepIndex + 1)];
    if (nextStep) setStep(nextStep);
  };

  return {
    step,
    setStep,
    isFirstStep: currentStepIndex === 0,
    goPrevious,
    goNext,
    drafts,
    entityList,
    floorOptions,
    roomOptions,
    changes,
    save,
  };
}
