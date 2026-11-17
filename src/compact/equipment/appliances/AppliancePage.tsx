import { useId, useState } from 'react';
import { ChevronLeft, EyeOff, PencilLine, Power } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import { ConfirmBar, EntityRow, RemainingEntities, isOff, type RunService } from './applianceControls';
import { APPLIANCE_BLOCKS } from './applianceBlocks';
import { claimedEntityIds, type Appliance } from './applianceModel';
import { AppliancePageEditor, type PageEdits } from './AppliancePageEditor';
import { useApplianceStatus } from './applianceStatus';
import { useProfileText } from './useProfileText';
import type { ReplacedDates } from '../consumables/consumableModel';
import type { DeviceEdits } from '../profiles/deviceEdits';
import type { ProfileText } from '../profiles/profileTypes';

type AppliancePageProps = {
  appliance: Appliance;
  areaName: string | null;
  states: HaEntityStateMap;
  run: RunService;
  callApi?: DashboardHaApiCaller;
  // May change the household's configuration (hide, edit the page, pick the kind).
  isAdmin: boolean;
  // A Home Assistant administrator: may press the actions kept for administrators.
  isHaAdmin?: boolean;
  hidden: boolean;
  onBack: () => void;
  onSetHidden: (hidden: boolean) => void;
  onOpenChannels?: () => void;
  // For administrators: the kinds an appliance can be said to be, the one
  // it was said to be (null: recognised by itself), and saying so.
  profileChoices?: ReadonlyArray<{ id: string; name: ProfileText }>;
  pinnedProfile?: string | null;
  onSetProfile?: (profileId: string | null) => void;
  // For administrators: saves the changes to this device's page; false when not taken.
  onSavePage?: (page: PageEdits) => Promise<boolean>;
  // What is stored for this device now (its page's changes, its actions).
  deviceEdits?: DeviceEdits;
  // When its consumables were last replaced, from the integration's sensor.
  consumableDates?: ReplacedDates;
};

// The domain whose turn_on and turn_off switch the appliance as a whole.
const POWER_DOMAINS = new Set(['climate', 'humidifier', 'fan', 'media_player', 'switch', 'vacuum']);

/**
 * Dispozitive › Aparate › one appliance: its header (where it is, what it
 * says, on and off), the blocks of its profile, then every other control,
 * setting and reading Home Assistant has for it.
 */
export function AppliancePage({
  appliance,
  areaName,
  states,
  run,
  callApi,
  isAdmin,
  isHaAdmin = false,
  hidden,
  onBack,
  onSetHidden,
  onOpenChannels,
  profileChoices,
  pinnedProfile = null,
  onSetProfile,
  onSavePage,
  deviceEdits,
  consumableDates,
}: AppliancePageProps) {
  const { t } = useI18n();
  const profileText = useProfileText();
  const profileSelectId = useId();
  const status = useApplianceStatus()(appliance, states, consumableDates);
  const [confirmHide, setConfirmHide] = useState(false);
  const [editing, setEditing] = useState(false);
  const primary = appliance.primaryEntityId;
  const primaryDomain = primary?.split('.', 1)[0] ?? '';
  const primaryState = primary ? states[primary] : undefined;
  const canPower = Boolean(primary) && POWER_DOMAINS.has(primaryDomain);
  const on = !isOff(primaryState?.state);
  const blockProps = { appliance, states, run, callApi, onOpenChannels, isHaAdmin, consumableDates };
  const sub = [areaName, [appliance.manufacturer, appliance.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  // The consumables, then the actions, sit under the other blocks unless the profile puts them elsewhere.
  const placed = (type: string) => appliance.profile.blocks.some((block) => block.type === type);
  const blocks = [
    ...appliance.profile.blocks,
    ...(appliance.consumables.length > 0 && !placed('consumables') ? [{ type: 'consumables' }] : []),
    ...(appliance.actions.length > 0 && !placed('actions') ? [{ type: 'actions' }] : []),
  ];
  const panel = blocks.map((block, index) => {
    const Block = APPLIANCE_BLOCKS[block.type as keyof typeof APPLIANCE_BLOCKS];
    return Block ? <Block key={`${block.type}-${index}`} {...blockProps} /> : null;
  });
  // What the blocks draw and what is pinned on top is not listed again below.
  const shown = claimedEntityIds(appliance);
  appliance.pinned.forEach((entity) => shown.add(entity.entityId));
  // Blocks drawn in two columns of their own (the TV, the litter box) take
  // the page's width; the others sit in the left column.
  const wide = appliance.profile.layout === 'wide';

  return (
    <div className="cx-page cx-equipment cx-eq-detail" data-testid="appliance-page">
      <header className="cx-eq-detail__header">
        <button type="button" className="cx-eq-back" onClick={onBack}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t('equipment.tab.appliances')}
        </button>
        <div className="cx-eq-detail__titles">
          <h1 className="cx-eq-detail__title">{appliance.name}</h1>
          {sub ? <span className="cx-eq-muted">{sub}</span> : null}
        </div>
        {canPower && primary ? (
          <button
            type="button"
            className="cx-power-button"
            data-on={on ? '' : undefined}
            disabled={!primaryState || primaryState.state === 'unavailable'}
            onClick={() => void run(primaryDomain, on ? 'turn_off' : 'turn_on', { entity_id: primary })}
          >
            <Power size={18} aria-hidden="true" />
            {t(on ? 'equipment.power.off' : 'equipment.power.on')}
          </button>
        ) : null}
      </header>

      {status.attention ? (
        <p className="cx-eq-warning" role="status">{status.attention}</p>
      ) : status.line ? (
        <p className="cx-eq-muted">{status.line}</p>
      ) : null}

      {editing && onSavePage ? (
        <AppliancePageEditor appliance={appliance} states={states} stored={deviceEdits} consumableDates={consumableDates} onSave={onSavePage} onClose={() => setEditing(false)} />
      ) : (
        <>
          {appliance.pinned.length > 0 ? (
            <section className="cx-eq-panel" aria-label={t('equipment.page.pinned')}>
              <ul className="cx-eq-rows">
                {appliance.pinned.map((entity) => (
                  <EntityRow key={entity.entityId} entity={entity} state={states[entity.entityId]} run={run} />
                ))}
              </ul>
            </section>
          ) : null}
        {wide ? (
          <>
            {panel}
            <div className="cx-eq-columns">
              <div className="cx-eq-column">
                <RemainingEntities entities={appliance.entities} states={states} run={run} shown={shown} />
              </div>
            </div>
          </>
        ) : (
          <div className="cx-eq-columns">
            <div className="cx-eq-column">{panel}</div>
            <div className="cx-eq-column">
              <RemainingEntities entities={appliance.entities} states={states} run={run} shown={shown} />
            </div>
          </div>
        )}
        </>
      )}

      {isAdmin && onSavePage && !editing ? (
        <button type="button" className="ui-button cx-eq-start" onClick={() => setEditing(true)}>
          <PencilLine size={15} aria-hidden="true" />
          {t('equipment.page.edit')}
        </button>
      ) : null}

      {isAdmin && profileChoices && onSetProfile ? (
        <div className="cx-eq-kind">
          <label htmlFor={profileSelectId}>{t('equipment.appliance.kind')}</label>
          <select id={profileSelectId} value={pinnedProfile ?? ''} onChange={(event) => onSetProfile(event.target.value || null)}>
            <option value="">{t('equipment.appliance.kindAuto', { name: pinnedProfile ? '…' : profileText(appliance.profile.name) })}</option>
            {profileChoices.map((choice) => (
              <option key={choice.id} value={choice.id}>{profileText(choice.name)}</option>
            ))}
          </select>
        </div>
      ) : null}

      {isAdmin ? (
        confirmHide ? (
          <ConfirmBar
            text={t('equipment.appliance.hideConfirm', { name: appliance.name })}
            confirmLabel={t('equipment.appliance.hide')}
            onConfirm={() => {
              setConfirmHide(false);
              onSetHidden(true);
            }}
            onCancel={() => setConfirmHide(false)}
          />
        ) : (
          <button type="button" className="ui-button cx-eq-start" onClick={() => (hidden ? onSetHidden(false) : setConfirmHide(true))}>
            <EyeOff size={15} aria-hidden="true" />
            {t(hidden ? 'equipment.appliances.show' : 'equipment.appliance.hide')}
          </button>
        )
      ) : null}
    </div>
  );
}
