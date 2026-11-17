import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Appliance } from '../appliances/applianceModel';
import { useStatusTools } from '../appliances/applianceStatus';
import { profileIcon } from '../appliances/profileIcons';
import type { StatusLine, StatusPart } from '../profiles/profileTypes';
import { RowActions, moved } from '../profileEditor/editorParts';
import { statusLineParts, statusPartText } from './statusLineModel';
import { StatusPartEditor, StatusValueEditor, sourceKey, type SourceOption } from './StatusPartEditor';

/**
 * A status line being edited, on a kind or on one device: its parts in
 * order, each with what it says now on a device shown, one open at a time;
 * the large number; and the line as the cards of the devices shown would
 * say it. Nothing is saved from here: the page around it saves.
 */

export const MAX_STATUS_PARTS = 6;

type Props = {
  line: StatusLine;
  sources: readonly SourceOption[];
  // The kind's parts, for "while another part is on".
  slots: readonly string[];
  states: HaEntityStateMap;
  // The appliances drawn with this line, which also give the parts' samples.
  previews: readonly Appliance[];
  onChange: (line: StatusLine) => void;
};

const nameOfSource = (part: StatusPart) => ('slot' in part.from ? part.from.slot : part.from.entity);

export function StatusLineEditor({ line, sources, slots, states, previews, onChange }: Props) {
  const { t } = useI18n();
  const tools = useStatusTools();
  const [open, setOpen] = useState<number | null>(null);
  const setParts = (parts: StatusPart[]) => onChange({ ...line, parts });

  const describe = (part: StatusPart) => {
    const known = sources.some((option) => sourceKey(option.from) === sourceKey(part.from));
    const when = part.when === undefined ? '' : part.when === 'on' ? t('equipment.status.edit.when.on') : t('equipment.status.edit.whenSlot', { name: part.when.slot });
    return [
      known ? nameOfSource(part) : t('equipment.status.edit.missingSource', { name: nameOfSource(part) }),
      part.attributes?.length ? part.attributes.join(' / ') : t('equipment.status.edit.state'),
      t(`equipment.status.edit.show.${part.show}` as TranslationKey),
      when,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const add = () => {
    const first = sources[0];
    if (!first) return;
    setParts([...line.parts, { from: first.from, show: 'text' }]);
    setOpen(line.parts.length);
  };

  return (
    <div className="cx-pe-status">
      {line.parts.length === 0 ? <p className="cx-pe-hint">{t('equipment.status.edit.none')}</p> : null}
      <ol className="cx-pe-blocks" aria-label={t('equipment.status.edit.parts')}>
        {line.parts.map((part, index) => {
          const name = t('equipment.status.edit.partName', { n: index + 1 });
          // Said on the first device it has something to say about.
          const now = previews.reduce<string | null>((found, appliance) => found ?? statusPartText(part, appliance, states, tools), null);
          return (
            <li key={index} className="cx-pe-action-row">
              <div className="cx-pe-action-row__head">
                <span className="cx-pe-blocks__name">
                  {now ? t('equipment.status.edit.sample', { n: index + 1, text: now }) : t('equipment.status.edit.silent', { n: index + 1 })}
                  <small>{describe(part)}</small>
                </span>
                <button type="button" className="ui-button" aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}>
                  {open === index ? t('equipment.actions.edit.done') : t('equipment.actions.edit.open', { name })}
                </button>
                <RowActions
                  name={name}
                  index={index}
                  count={line.parts.length}
                  onMove={
                    line.parts.length > 1
                      ? (to) => {
                          setOpen(null);
                          setParts(moved(line.parts, index, to));
                        }
                      : undefined
                  }
                  onRemove={() => {
                    setOpen(null);
                    setParts(line.parts.filter((_, other) => other !== index));
                  }}
                />
              </div>
              {open === index ? (
                <StatusPartEditor
                  part={part}
                  sources={sources}
                  slots={slots}
                  states={states}
                  onChange={(next) => setParts(line.parts.map((entry, other) => (other === index ? next : entry)))}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <div className="cx-pe-status__add">
        <button type="button" className="ui-button cx-eq-start" disabled={line.parts.length >= MAX_STATUS_PARTS || sources.length === 0} onClick={add}>
          <Plus size={15} aria-hidden="true" />
          {t('equipment.status.edit.add')}
        </button>
        <span className="cx-pe-hint">{t('equipment.status.edit.max', { count: MAX_STATUS_PARTS })}</span>
      </div>

      <div className="cx-pe-field">
        <label className="cx-pe-check">
          <input
            type="checkbox"
            checked={Boolean(line.value)}
            disabled={!line.value && sources.length === 0}
            onChange={(event) => onChange(event.target.checked && sources[0] ? { ...line, value: { from: sources[0].from } } : { parts: line.parts })}
          />
          {t('equipment.status.edit.valueShow')}
        </label>
        <p className="cx-pe-hint">{t('equipment.status.edit.valueHint')}</p>
        {line.value ? <StatusValueEditor value={line.value} sources={sources} states={states} onChange={(value) => onChange({ ...line, value })} /> : null}
      </div>

      <div className="cx-pe-field">
        <span className="cx-pe-field__label">{t('equipment.status.edit.previewTitle')}</span>
        {previews.length === 0 ? (
          <p className="cx-pe-hint">{t('equipment.status.edit.previewNone')}</p>
        ) : (
          <div className="cx-eq-tiles">
            {previews.slice(0, 4).map((appliance) => {
              const said = statusLineParts(line, appliance, states, tools);
              const Icon = profileIcon(appliance.profile.icon);
              return (
                <div key={appliance.id} className="cx-eq-tile cx-pe-status__tile" data-testid="status-preview">
                  <span className="cx-eq-tile__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <span className="cx-eq-tile__text">
                    <span className="cx-eq-tile__name">{appliance.name}</span>
                    <span className="cx-eq-tile__status">{said.parts.join(' · ') || t('equipment.status.edit.emptyLine')}</span>
                  </span>
                  {said.value ? <span className="cx-eq-tile__value">{said.value}</span> : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
