// One entity in the section editor, with the switch that shows or hides it in
// the room.
import { Switch } from '../../../components/compact';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomSectionDeviceEntityTarget } from '../sectionDeviceTargetsModel';
import { TargetIcon } from './TargetIcon';

export function EntityVisibilityRow({
  entity,
  onToggleVisibility,
  disabled,
}: {
  entity: RoomSectionDeviceEntityTarget;
  onToggleVisibility: (entityId: string) => void;
  disabled: boolean;
}) {
  const rt = useRoomsTranslations();
  return (
    <li className="cx-edit-row">
      <TargetIcon domain={entity.domain} />
      <span className="cx-rooms-row__text">
        <span className="cx-rooms-row__name">{entity.name}</span>
        <span className="cx-rooms-row__meta">{entity.status}</span>
      </span>
      <Switch
        checked={entity.isVisible}
        onChange={() => onToggleVisibility(entity.entityId)}
        label={rt('showInRoom', { name: entity.name })}
        disabled={disabled}
      />
    </li>
  );
}
