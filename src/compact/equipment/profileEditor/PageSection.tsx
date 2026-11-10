import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { APPLIANCE_BLOCKS } from '../appliances/applianceBlocks';
import { RemainingEntities } from '../appliances/applianceControls';
import { blockHasContent, claimedEntityIds, type Appliance, type CandidateDevice } from '../appliances/applianceModel';
import { BLOCK_TYPES } from '../profiles/profileCatalogue';
import type { ApplianceProfile } from '../profiles/profileTypes';
import { Field, RowActions, moved } from './editorParts';

/**
 * The page of the profile's appliances: its blocks, in order (each block at
 * most once), and how it looks on a real device of the house. A block with
 * nothing to draw on that device says what it needs instead of drawing half
 * of itself; on the real page it is simply left out. Whatever no block
 * draws is listed under them, as on every appliance page.
 */

const blockName = (type: string) => `equipment.types.block.${type}` as TranslationKey;
// The preview only shows: its buttons do nothing.
const noRun = async () => false;

type Props = {
  draft: ApplianceProfile;
  devices: readonly CandidateDevice[];
  states: HaEntityStateMap;
  previewId: string;
  preview: Appliance | null;
  onPreview: (deviceId: string) => void;
  onChange: (patch: Partial<ApplianceProfile>) => void;
};

export function PageSection({ draft, devices, states, previewId, preview, onPreview, onChange }: Props) {
  const { t } = useI18n();
  const blocks = draft.blocks;
  const free = BLOCK_TYPES.filter((type) => !blocks.some((block) => block.type === type));

  return (
    <div className="cx-eq-columns">
      <div className="cx-eq-column">
        <ol className="cx-pe-blocks">
          {blocks.map((block, index) => (
            <li key={block.type}>
              <span className="cx-pe-blocks__name">
                {t(blockName(block.type))}
                {preview && !blockHasContent(preview, block.type) ? <small>{t('equipment.types.page.blockEmpty', { name: preview.name })}</small> : null}
              </span>
              <RowActions
                name={t(blockName(block.type))}
                index={index}
                count={blocks.length}
                onMove={blocks.length > 1 ? (to) => onChange({ blocks: moved(blocks, index, to) }) : undefined}
                onRemove={() => onChange({ blocks: blocks.filter((_, position) => position !== index) })}
              />
            </li>
          ))}
        </ol>
        {blocks.length === 0 ? <p className="cx-pe-hint">{t('equipment.types.page.noBlocks')}</p> : null}
        <Field label={t('equipment.types.page.add')} hint={t('equipment.types.page.addHint')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value="" disabled={free.length === 0} onChange={(event) => event.target.value && onChange({ blocks: [...blocks, { type: event.target.value }] })}>
              <option value="">{t('equipment.types.page.addPick')}</option>
              {free.map((type) => (
                <option key={type} value={type}>{t(blockName(type))}</option>
              ))}
            </select>
          )}
        </Field>
        <label className="cx-pe-check">
          <input type="checkbox" checked={draft.layout === 'wide'} onChange={(event) => onChange({ layout: event.target.checked ? 'wide' : undefined })} />
          {t('equipment.types.page.wide')}
        </label>
      </div>

      <div className="cx-eq-column">
        <Field label={t('equipment.types.page.previewOn')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value={previewId} onChange={(event) => onPreview(event.target.value)}>
              {devices.map((device) => (
                <option key={device.id} value={device.id}>{device.name}</option>
              ))}
            </select>
          )}
        </Field>
        {preview ? (
          <div className="cx-pe-preview" inert aria-label={t('equipment.types.page.preview', { name: preview.name })}>
            {blocks.map((block) => {
              const Block = APPLIANCE_BLOCKS[block.type as keyof typeof APPLIANCE_BLOCKS];
              if (!Block) return null;
              return blockHasContent(preview, block.type) ? (
                <Block key={block.type} appliance={preview} states={states} run={noRun} />
              ) : (
                <p key={block.type} className="cx-pe-placeholder">
                  {t('equipment.types.page.placeholder', { block: t(blockName(block.type)), name: preview.name })}
                </p>
              );
            })}
            <RemainingEntities entities={preview.entities} states={states} run={noRun} shown={claimedEntityIds(preview)} />
          </div>
        ) : (
          <p className="cx-pe-hint">{t('equipment.types.page.noDevice')}</p>
        )}
      </div>
    </div>
  );
}
