import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { profileIcon } from '../appliances/applianceBlocks';
import { discoverAppliances } from '../appliances/applianceModel';
import { ConfirmBar } from '../appliances/applianceControls';
import type { useApplianceSettings } from '../appliances/useApplianceSettings';
import { useProfileText } from '../appliances/useProfileText';
import { compileProfiles, effectiveProfiles, effectiveRules, pinnedProfiles } from '../profiles/applianceSettings';
import { BUILT_IN_PROFILES } from '../profiles/builtIn';
import { draftOf, profileKind } from './editorModel';
import { RulesSection } from './RulesSection';
import type { HouseInput } from './useDraftHouse';

/**
 * Dispozitive › Aparate › Tipuri: the kinds of appliance Casa UI knows (the
 * ones it comes with, changed or not, and the household's own), each with
 * how many devices of the house it has now, and the rules for devices no
 * kind recognises.
 */

type Props = {
  house: HouseInput;
  store: ReturnType<typeof useApplianceSettings>;
  onBack: () => void;
  onOpen: (profileId: string) => void;
  onCopy: (profileId: string) => void;
};

export function ProfilesListPage({ house, store, onBack, onOpen, onCopy }: Props) {
  const { t } = useI18n();
  const text = useProfileText();
  const { profiles: stored, rules: storedRules, devices: storedDevices } = store.settings;
  const rules = useMemo(() => effectiveRules(storedRules), [storedRules]);
  const compiled = useMemo(() => compileProfiles(effectiveProfiles(stored)), [stored]);
  const counts = useMemo(() => {
    const appliances = discoverAppliances({
      ...house,
      rules,
      profiles: compiled,
      deviceProfiles: pinnedProfiles(storedDevices),
    });
    const byProfile = new Map<string, number>();
    appliances.forEach((appliance) => byProfile.set(appliance.profile.id, (byProfile.get(appliance.profile.id) ?? 0) + 1));
    return byProfile;
  }, [compiled, house, rules, storedDevices]);
  const rulesHouse = useMemo(() => ({ ...house, profiles: compiled, deviceEdits: storedDevices }), [compiled, house, storedDevices]);
  // A draft of the rules is lost on leaving: the page asks first.
  const [rulesDirty, setRulesDirty] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const leave = (go: () => void) => (rulesDirty ? setLeaving(() => go) : go());

  const builtInIds = BUILT_IN_PROFILES.map((profile) => profile.id);
  const rows = [...builtInIds, ...Object.keys(stored).filter((id) => !builtInIds.includes(id))]
    .map((id) => ({ id, kind: profileKind(id, stored), profile: draftOf(id, stored) }))
    .filter((row): row is typeof row & { profile: NonNullable<typeof row.profile> } => Boolean(row.profile))
    .sort((left, right) => left.profile.order - right.profile.order);

  return (
    <div className="cx-page cx-equipment cx-eq-detail cx-pe" data-testid="profiles-list">
      <header className="cx-eq-detail__header">
        <button type="button" className="cx-eq-back" onClick={() => leave(onBack)}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t('equipment.tab.appliances')}
        </button>
        <div className="cx-eq-detail__titles">
          <h1 className="cx-eq-detail__title">{t('equipment.types.title')}</h1>
          <span className="cx-eq-muted">{t('equipment.types.subtitle')}</span>
        </div>
        <button type="button" className="cx-eq-primary" disabled={store.readOnly} onClick={() => leave(() => onCopy('other'))}>
          <Plus size={16} aria-hidden="true" />
          {t('equipment.types.new')}
        </button>
      </header>
      {store.readOnly ? <p className="cx-eq-warning" role="status">{t('equipment.types.newerDocument')}</p> : null}
      {leaving ? (
        <ConfirmBar
          text={t('equipment.types.leaveConfirm')}
          confirmLabel={t('equipment.types.discard')}
          onConfirm={() => {
            const go = leaving;
            setLeaving(null);
            go();
          }}
          onCancel={() => setLeaving(null)}
        />
      ) : null}
      {store.saveFailed ? <p className="cx-eq-error" role="alert">{t('equipment.appliances.saveFailed')}</p> : null}

      <ul className="cx-pe-types">
        {rows.map(({ id, kind, profile }) => {
          const Icon = profileIcon(profile.icon);
          return (
            <li key={id} data-disabled={kind === 'disabled' ? '' : undefined}>
              <button type="button" className="cx-pe-type" onClick={() => leave(() => onOpen(id))}>
                <span className="cx-eq-tile__icon" aria-hidden="true">
                  <Icon size={20} />
                </span>
                <span className="cx-eq-tile__text">
                  <span className="cx-eq-tile__name">{text(profile.name)}</span>
                  <span className="cx-eq-tile__status">
                    {t(`equipment.types.kind.${kind}` as TranslationKey)}
                    {' · '}
                    {t('equipment.types.devicesNow', { count: counts.get(id) ?? 0 })}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              <button type="button" className="cx-pe-icon" disabled={store.readOnly} aria-label={t('equipment.types.copy', { name: text(profile.name) })} title={t('equipment.types.copy', { name: text(profile.name) })} onClick={() => leave(() => onCopy(id))}>
                <Copy size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>

      <RulesSection house={rulesHouse} store={store} onDirtyChange={setRulesDirty} />
    </div>
  );
}
