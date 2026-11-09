// The top of the Rooms page: the property switch when there are several, the
// rooms (chips on a wide screen, the room switcher on a phone), the floor
// button, the room's name, how warm and humid it is, and what is on in it.
import { ChevronDown } from 'lucide-react';
import { StatusChip } from '../../../components/compact';
import { getFloorIcon } from '../../../compact/rooms/floorIcon';
import { RoomSwitcher } from '../../../compact/rooms/RoomSwitcher';
import { PageActivityButton } from '../../../compact/shell/ShellActivity';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { cn } from '../../../utils/cn';
import type { RoomStatusChip } from '../roomSummaryModel';
import type { RoomPropertyScope } from '../useRoomPropertyScope';
import type { RoomSelection } from '../useRoomSelection';
import type { RoomTitleScroller } from '../useRoomTitleScroller';
import { PropertySwitch } from './PropertySwitch';
import { RoomsTopTab } from './RoomsTopTab';

export function RoomsHeader({
  isMobile,
  selection,
  scope,
  titleScroller,
  ambientSubtitle,
  statusChips,
  onOpenFloors,
  onManageProperties,
}: {
  isMobile: boolean;
  selection: RoomSelection;
  scope: RoomPropertyScope;
  titleScroller: RoomTitleScroller;
  ambientSubtitle: string;
  statusChips: RoomStatusChip[];
  onOpenFloors: () => void;
  // Offered to a user who manages rooms.
  onManageProperties?: () => void;
}) {
  const rt = useRoomsTranslations();
  const { roomTabs, activeRoomTab, setActiveRoomId, currentFloor, currentFloorLabel, activeRoomTitle } = selection;
  const CurrentFloorIcon = getFloorIcon(currentFloor);
  return (
    <header
      data-testid="rooms-page-header"
      className="rooms-page-header w-full"
      style={isMobile ? undefined : { gridArea: 'header' }}
    >
      <div className="rooms-page-header-surface">
        {/*
          The property switch sits above the floor selector because a property
          contains floors, not the other way round. It renders only when more
          than one property was detected, so a single-home installation sees no
          extra control and no extra header height.
        */}
        {scope.hasMultipleProperties ? (
          <PropertySwitch
            properties={scope.roomProperties}
            selectedPropertyId={scope.selectedProperty?.id}
            propertyLabel={scope.propertyLabel}
            onSelect={scope.selectProperty}
            onManage={onManageProperties}
          />
        ) : null}
        <div className="flex min-w-0 items-center gap-3">
          {isMobile ? (
            // A phone: the room's name in large and the rooms on either side,
            // instead of a row of chips to scroll and hit with a thumb.
            <RoomSwitcher
              rooms={roomTabs}
              activeId={activeRoomTab?.id ?? null}
              onSelect={setActiveRoomId}
              floor={{ label: currentFloorLabel, onOpen: onOpenFloors }}
            />
          ) : (
          <div
            ref={titleScroller.scrollerRef}
            onPointerDown={titleScroller.onPointerDown}
            onPointerMove={titleScroller.onPointerMove}
            onPointerUp={titleScroller.onPointerEnd}
            onPointerCancel={titleScroller.onPointerEnd}
            onClickCapture={titleScroller.onClickCapture}
            onScroll={titleScroller.onScroll}
            data-testid="rooms-title-scroller"
            style={titleScroller.maskStyle}
            className="flex min-w-0 flex-1 cursor-default touch-auto select-none items-center overflow-x-auto overscroll-x-contain pr-4 hide-scrollbar"
          >
            <nav aria-label={rt('selectRoom')} className="flex min-w-max items-center gap-1.5">
              {roomTabs.map((tab) => (
                <RoomsTopTab
                  key={tab.id}
                  tab={tab}
                  isActive={tab.id === activeRoomTab?.id}
                  onClick={() => setActiveRoomId(tab.id)}
                />
              ))}
            </nav>
          </div>
          )}
          {/* On a phone the floors are chosen from the room list. */}
          {isMobile ? null : (
          <button
            type="button"
            onClick={onOpenFloors}
            className={cn(
              // `mr-1` pulls the control off the rounded screen corner on
              // phones, where the page gutter alone leaves it hard to reach.
              'ui-control touch-target-44 mr-1 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 text-xs font-semibold tracking-tight transition-all active:scale-95 sm:mr-0 sm:w-auto sm:gap-1 sm:px-4',
            )}
            aria-label={rt('openFloors', { floor: currentFloorLabel })}
            aria-haspopup="dialog"
            title={currentFloorLabel}
          >
            <CurrentFloorIcon className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
            <span className="hidden max-w-[12rem] truncate sm:inline lg:max-w-none">{currentFloorLabel}</span>
            <ChevronDown className="hidden h-3 w-3 text-[color:var(--ui-text-tertiary)] sm:block" />
          </button>
          )}
          {/* Activity, one tap away on phones. */}
          <PageActivityButton className="mr-1" />
        </div>
        <h1
          className={cn('rooms-page-title dashboard-page-title mt-4 truncate', isMobile && 'sr-only')}
          aria-live="polite"
          title={activeRoomTitle}
        >
          {activeRoomTitle}
        </h1>
        <p className="mt-0.5 pl-1 text-xs font-medium text-[color:var(--ui-text-secondary)] sm:pl-0">
          {ambientSubtitle}
        </p>
        {statusChips.length > 0 ? (
          <div className="cx-chip-row mt-3">
            {statusChips.map((chip) => (
              <StatusChip key={chip.id} icon={chip.icon} value={chip.value} label={chip.label} />
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}
