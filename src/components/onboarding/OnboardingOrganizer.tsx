// The setup's organizer: floors, rooms and entity names and rooms in Home
// Assistant, edited as local drafts on four tabs and saved together after the
// review. This file lays out the tab shown; the state lives in ./organizer/
// (put together by useOnboardingOrganizer), with the tabs in
// ./organizer/steps/.
import { OrganizerActions } from './organizer/OrganizerActions';
import { OrganizerAlerts } from './organizer/OrganizerAlerts';
import { OrganizerLoading } from './organizer/OrganizerLoading';
import { OrganizerPermissionNotice } from './organizer/OrganizerPermissionNotice';
import { OrganizerTabs } from './organizer/OrganizerTabs';
import { EntitiesStep } from './organizer/steps/EntitiesStep';
import { FloorsStep } from './organizer/steps/FloorsStep';
import { ReviewStep } from './organizer/steps/ReviewStep';
import { RoomsStep } from './organizer/steps/RoomsStep';
import { useOnboardingOrganizer, type OnboardingOrganizerProps } from './organizer/useOnboardingOrganizer';

export function OnboardingOrganizer({ callApi, canManage, onBack, onComplete, onReconnect }: OnboardingOrganizerProps) {
  const { step, setStep, isFirstStep, goPrevious, goNext, drafts, entityList, floorOptions, roomOptions, changes, save } =
    useOnboardingOrganizer({ callApi, canManage, onBack, onComplete });

  if (!canManage) {
    return <OrganizerPermissionNotice onContinue={onComplete} />;
  }

  if (drafts.loading) {
    return <OrganizerLoading />;
  }

  return (
    <>
      <OrganizerTabs value={step} onChange={setStep} />

      <OrganizerAlerts
        loadError={drafts.loadError}
        saveError={save.saveError}
        onRetryLoad={() => void drafts.loadOrganization()}
      />

      {step === 'floors' ? (
        <FloorsStep
          floors={drafts.floors}
          onAdd={drafts.addFloor}
          onUpdate={drafts.updateFloor}
          onRemove={drafts.removeDraftFloor}
        />
      ) : null}

      {step === 'rooms' ? (
        <RoomsStep
          rooms={drafts.rooms}
          floorOptions={floorOptions}
          onAdd={drafts.addRoom}
          onUpdate={drafts.updateRoom}
          onRemove={drafts.removeDraftRoom}
        />
      ) : null}

      {step === 'entities' ? (
        <EntitiesStep
          search={entityList.entitySearch}
          onSearchChange={entityList.setEntitySearch}
          filteredEntityCount={entityList.filteredEntityCount}
          visibleEntities={entityList.visibleEntities}
          roomOptions={roomOptions}
          hasMoreEntities={entityList.hasMoreEntities}
          onShowMore={entityList.showMoreEntities}
          onUpdate={drafts.updateEntity}
        />
      ) : null}

      {step === 'review' ? (
        <ReviewStep changes={changes} saving={save.saving} saveProgress={save.saveProgress} />
      ) : null}

      <OrganizerActions
        isFirstStep={isFirstStep}
        isReviewStep={step === 'review'}
        saving={save.saving}
        totalChanges={changes.totalChanges}
        showReconnect={Boolean(drafts.loadError)}
        onPrevious={goPrevious}
        onNext={goNext}
        onReconnect={onReconnect}
        onApply={() => void save.applyOrganization()}
      />
    </>
  );
}
