// A device's name in an editor row, with its device name when that says
// something more, and a detail line (its kinds, or where it is now).
import { formatGroupTitle } from '../roomTextModel';
import { hasDistinctDeviceName, type RoomSectionDeviceTarget } from '../sectionDeviceTargetsModel';

export function TargetText({ target, extra }: { target: RoomSectionDeviceTarget; extra?: string }) {
  return (
    <span className="cx-rooms-row__text">
      <span className="cx-rooms-row__name">{formatGroupTitle(target.name)}</span>
      <span className="cx-rooms-row__meta">
        {[hasDistinctDeviceName(target) ? target.deviceName : null, extra ?? target.subtitle].filter(Boolean).join(' · ')}
      </span>
    </span>
  );
}
