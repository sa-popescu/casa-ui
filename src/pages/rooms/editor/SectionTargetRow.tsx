// One device in the section editor's list. While selecting, the whole row is
// one button; otherwise a single entity is its own row with a switch, and a
// device with several lists each one under its name.
import { Check } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { formatDomainLabel } from '../entityLabelModel';
import { formatGroupTitle } from '../roomTextModel';
import { hasDistinctDeviceName, type RoomSectionDeviceTarget } from '../sectionDeviceTargetsModel';
import { EntityVisibilityRow } from './EntityVisibilityRow';
import { TargetIcon } from './TargetIcon';
import { TargetText } from './TargetText';

export function SectionTargetRow({
  target,
  isSelectionMode,
  isSelected,
  busy,
  onToggleSelected,
  onToggleVisibility,
}: {
  target: RoomSectionDeviceTarget;
  isSelectionMode: boolean;
  isSelected: boolean;
  busy: boolean;
  onToggleSelected: (targetId: string) => void;
  onToggleVisibility: (entityId: string) => void;
}) {
  const rt = useRoomsTranslations();
  const visibleCount = target.entities.filter((entity) => entity.isVisible).length;
  const countLabel =
    target.entities.length > 1
      ? `${rt('visibleCount', { visible: visibleCount, total: target.entities.length })} · ${target.domains
          .map((domain) => formatDomainLabel(domain, rt))
          .join(' / ')}`
      : undefined;

  // Selecting: the whole row is one button and holds no other control.
  if (isSelectionMode) {
    return (
      <li>
        <button
          type="button"
          className="cx-rooms-select-row"
          aria-pressed={isSelected}
          onClick={() => onToggleSelected(target.id)}
          disabled={busy}
        >
          <span className="cx-rooms-check" aria-hidden="true">
            {isSelected ? <Check size={14} strokeWidth={3} /> : null}
          </span>
          <TargetIcon domain={target.domains[0] ?? ''} />
          <TargetText target={target} extra={countLabel} />
        </button>
      </li>
    );
  }

  const onlyEntity = target.entities.length === 1 ? target.entities[0] : undefined;
  if (onlyEntity) {
    return <EntityVisibilityRow entity={onlyEntity} onToggleVisibility={onToggleVisibility} disabled={busy} />;
  }

  return (
    <li className="cx-rooms-device">
      <div className="cx-rooms-device__header">
        <span className="cx-rooms-row__name">{formatGroupTitle(target.name)}</span>
        <span className="cx-rooms-row__meta">
          {[hasDistinctDeviceName(target) ? target.deviceName : null, countLabel].filter(Boolean).join(' · ')}
        </span>
      </div>
      <ul className="cx-rooms-device__entities">
        {target.entities.map((entity) => (
          <EntityVisibilityRow
            key={entity.entityId}
            entity={entity}
            onToggleVisibility={onToggleVisibility}
            disabled={busy}
          />
        ))}
      </ul>
    </li>
  );
}
