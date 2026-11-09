// The icon of a domain at the start of an editor row.
import { iconForDomain } from '../entityLabelModel';

export function TargetIcon({ domain }: { domain: string }) {
  const Icon = iconForDomain(domain);
  return (
    <span className="cx-edit-row__icon" aria-hidden="true">
      <Icon size={18} strokeWidth={2} />
    </span>
  );
}
