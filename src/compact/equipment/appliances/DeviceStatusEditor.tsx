import { useId } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import type { StatusLine } from '../profiles/profileTypes';
import { statusLineOf } from '../status/builtInLines';
import { StatusLineEditor } from '../status/StatusLineEditor';
import { statusLineParts } from '../status/statusLineModel';
import type { SourceOption } from '../status/StatusPartEditor';
import type { Appliance } from './applianceModel';
import { useStatusTools } from './applianceStatus';
import { useProfileText } from './useProfileText';

/**
 * The line under one appliance's name, in "Edit page": its kind's, or one of
 * its own that starts as a copy of the kind's and may also read any entity
 * of this device. The other devices of the kind keep the kind's line.
 */

type Props = {
  appliance: Appliance;
  states: HaEntityStateMap;
  // Its own line; none when it says what its kind says.
  status: StatusLine | undefined;
  onChange: (status: StatusLine | undefined) => void;
};

/** What its own line may read: the kind's parts as found on it, then its own entities. */
function deviceSources(appliance: Appliance): SourceOption[] {
  const slots = Object.keys(appliance.profile.slots).map((slot): SourceOption => {
    const entity = appliance.slots[slot]?.[0];
    return { from: { slot }, entityId: entity?.entityId ?? null, label: entity ? `${slot} · ${entity.label}` : slot };
  });
  const own = appliance.entities
    .filter((entity) => !entity.hidden)
    .map((entity): SourceOption => ({ from: { entity: entity.entityId }, entityId: entity.entityId, label: `${entity.label} (${entity.entityId})` }));
  return [...slots, ...own];
}

// A copy the household changes without touching the kind's.
const copyOf = (line: StatusLine): StatusLine => JSON.parse(JSON.stringify(line)) as StatusLine;

export function DeviceStatusEditor({ appliance, states, status, onChange }: Props) {
  const { t } = useI18n();
  const text = useProfileText();
  const tools = useStatusTools();
  const radioName = useId();
  const titleId = useId();
  const kindLine = statusLineOf(appliance.profile.status);
  const kindSays = statusLineParts(kindLine, appliance, states, tools).parts.join(' · ');

  return (
    <section className="cx-eq-panel" aria-labelledby={titleId}>
      <h2 id={titleId} className="cx-eq-panel__title">{t('equipment.page.status.title')}</h2>
      <p className="cx-pe-hint">{t('equipment.page.status.hint')}</p>
      <fieldset className="cx-pe-fieldset">
        <legend className="cx-pe-field__label">{t('equipment.page.status.which')}</legend>
        <label className="cx-pe-check">
          <input type="radio" name={radioName} checked={!status} onChange={() => onChange(undefined)} />
          <span>
            {t('equipment.page.status.kind', { name: text(appliance.profile.name) })}
            <small className="cx-pe-status__said">{kindSays || t('equipment.status.edit.emptyLine')}</small>
          </span>
        </label>
        <label className="cx-pe-check">
          <input type="radio" name={radioName} checked={Boolean(status)} onChange={() => onChange(copyOf(kindLine))} />
          {t('equipment.page.status.own')}
        </label>
      </fieldset>
      {status ? (
        <StatusLineEditor
          line={status}
          sources={deviceSources(appliance)}
          slots={Object.keys(appliance.profile.slots)}
          states={states}
          previews={[appliance]}
          onChange={onChange}
        />
      ) : null}
    </section>
  );
}
