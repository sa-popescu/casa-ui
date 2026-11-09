// One row of the lockout editor: the entity that holds a light (or every light
// of the room) off, and the timer that says for how long.
import GlassDropdown from '../../../components/ui/GlassDropdown';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { LockoutBinding } from '../../../services/lightLockouts';
import type { HaEntityStateMap } from '../../../types/ha';
import { buildLockoutPickerOptions } from '../roomLockoutModel';

export function LockoutBindingRow({
  title,
  referenceEntityId,
  binding,
  inheritedFromRoom,
  holdCandidateIds,
  timerCandidateIds,
  haStates,
  commit,
}: {
  title: string;
  // The light the candidates are ranked against, by name.
  referenceEntityId: string;
  binding: LockoutBinding | undefined;
  inheritedFromRoom: boolean;
  holdCandidateIds: string[];
  timerCandidateIds: string[];
  haStates: HaEntityStateMap;
  commit: (next: LockoutBinding | null) => void;
}) {
  const rt = useRoomsTranslations();
  const holdOptions = buildLockoutPickerOptions(referenceEntityId, holdCandidateIds, binding?.holdEntityId, haStates, rt);
  const timerOptions = buildLockoutPickerOptions(referenceEntityId, timerCandidateIds, binding?.timerEntityId, haStates, rt);
  const holdSelected = holdOptions.find((option) => option.id === (binding?.holdEntityId ?? '')) ?? holdOptions[0] ?? null;
  const timerSelected = timerOptions.find((option) => option.id === (binding?.timerEntityId ?? '')) ?? timerOptions[0] ?? null;
  return (
    <div className="min-w-0 border-b border-[color:var(--ui-separator)] pb-3 last:border-0 last:pb-0">
      <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">{title}</p>
      {inheritedFromRoom ? (
        <p className="mt-0.5 truncate text-xs text-[color:var(--ui-text-secondary)]">{rt('lockoutInherited')}</p>
      ) : null}
      <div className="mt-2 grid min-w-0 gap-2">
        <GlassDropdown
          size="compact"
          portalZIndex={280}
          label={rt('lockoutHoldEntity')}
          options={holdOptions}
          selected={holdSelected}
          onChange={(option) =>
            commit(option.id ? { holdEntityId: option.id, timerEntityId: binding?.timerEntityId } : null)
          }
        />
        <GlassDropdown
          size="compact"
          portalZIndex={280}
          label={rt('lockoutTimerEntity')}
          options={timerOptions}
          selected={timerSelected}
          disabled={!binding?.holdEntityId}
          onChange={(option) => {
            if (!binding?.holdEntityId) return;
            commit(
              option.id
                ? { holdEntityId: binding.holdEntityId, timerEntityId: option.id }
                : { holdEntityId: binding.holdEntityId },
            );
          }}
        />
      </div>
    </div>
  );
}
