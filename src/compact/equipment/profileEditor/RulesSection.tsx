import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { candidateDevices } from '../appliances/applianceModel';
import type { useApplianceSettings } from '../appliances/useApplianceSettings';
import { effectiveRules } from '../profiles/applianceSettings';
import { DEFAULT_APPLIANCE_RULES, type ApplianceRules } from '../profiles/recognizeDevice';
import { canonical, houseOptions } from './editorModel';
import { PickMany, SectionCard, useDomainLabel } from './editorParts';
import { RULE_LISTS, isRuleChanged, resetRule, ruleExamples, ruleMoves, storedRulesOf, type HouseForRules, type RuleList } from './rulesModel';

/**
 * What counts as an appliance besides what a kind recognises: the plain page
 * for the rest, the integrations left out, and under "Advanced" the three
 * lists of Home Assistant domains. Every change stays a draft, with the
 * appliances a save would bring in and take out, until Save; each changed
 * list has its own "Original", and the section one for all of them.
 */

// Under this many names a list says them all.
const NAMES_SHOWN = 8;
const DOMAIN_LISTS = ['excludedDomains', 'applianceDomains', 'ownedDomains'] as const;

const TEXTS: Record<RuleList, { label: TranslationKey; hint: TranslationKey }> = {
  skippedPlatforms: { label: 'equipment.types.rules.skipped', hint: 'equipment.types.rules.skippedHint' },
  excludedDomains: { label: 'equipment.types.rules.excluded', hint: 'equipment.types.rules.excludedHint' },
  applianceDomains: { label: 'equipment.types.rules.appliance', hint: 'equipment.types.rules.applianceHint' },
  ownedDomains: { label: 'equipment.types.rules.owned', hint: 'equipment.types.rules.ownedHint' },
};

type Props = {
  house: HouseForRules;
  store: ReturnType<typeof useApplianceSettings>;
  // The draft differs from what is stored: the page asks before leaving.
  onDirtyChange?: (dirty: boolean) => void;
};

export function RulesSection({ house, store, onDirtyChange }: Props) {
  const { t } = useI18n();
  const domainLabel = useDomainLabel();
  const stored = useMemo(() => effectiveRules(store.settings.rules), [store.settings.rules]);
  const [draft, setDraftState] = useState<ApplianceRules | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const rules = draft ?? stored;
  const dirty = draft !== null && canonical(storedRulesOf(draft)) !== canonical(storedRulesOf(stored));
  const readOnly = store.readOnly;

  const setDraft = (next: ApplianceRules | null) => {
    setDraftState(next);
    onDirtyChange?.(next !== null && canonical(storedRulesOf(next)) !== canonical(storedRulesOf(stored)));
  };
  const change = (patch: Partial<ApplianceRules>) => setDraft({ ...rules, ...patch });

  const options = useMemo(() => houseOptions(candidateDevices({ ...house, rules: { ...stored, skippedPlatforms: [] } })), [house, stored]);
  const examples = useMemo(() => ruleExamples(house, rules), [house, rules]);
  const moves = useMemo(() => (dirty ? ruleMoves(house, stored, rules) : null), [dirty, house, rules, stored]);

  const names = (list: readonly string[]) =>
    list.length <= NAMES_SHOWN ? list.join(', ') : t('equipment.types.rules.more', { names: list.slice(0, NAMES_SHOWN).join(', '), count: list.length - NAMES_SHOWN });
  const offered = (field: RuleList) => {
    const base = field === 'skippedPlatforms' ? options.platforms : options.domains;
    return [...new Set([...base, ...DEFAULT_APPLIANCE_RULES[field], ...rules[field]])].sort((left, right) => left.localeCompare(right));
  };

  const save = async () => {
    setSaving(true);
    const base = canonical(store.settings.rules);
    const result = await store.save(
      (current) => ({ ...current, rules: storedRulesOf(rules) }),
      // Unless saving over someone else's on purpose, after a conflict.
      conflict ? undefined : (latest) => canonical(latest.rules) === base,
    );
    setSaving(false);
    if (result === 'conflict') setConflict(true);
    else if (result === 'saved') {
      setConflict(false);
      setDraft(null);
    }
  };

  const listField = (field: RuleList) => {
    const changed = isRuleChanged(rules, field);
    return (
      <div key={field} className="cx-pe-rule">
        <PickMany
          label={t(TEXTS[field].label)}
          values={rules[field]}
          options={offered(field)}
          optionLabel={field === 'skippedPlatforms' ? undefined : domainLabel}
          emptyLabel={t('equipment.types.rules.pickFirst')}
          onChange={(values) => change({ [field]: values })}
        />
        <p className="cx-pe-hint">{t(TEXTS[field].hint)}</p>
        <p className="cx-pe-hint">
          {examples[field].length > 0 ? t('equipment.types.rules.examples', { names: names(examples[field]) }) : t('equipment.types.rules.examplesNone')}
        </p>
        {changed ? (
          <span className="cx-pe-rule__changed">
            <span className="cx-eq-badge">{t('equipment.types.kind.modified')}</span>
            <button type="button" className="ui-button cx-pe-reset" disabled={readOnly} onClick={() => setDraft(resetRule(rules, field))}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('equipment.types.resetSection')}
            </button>
          </span>
        ) : null}
      </div>
    );
  };
  const advancedChanged = DOMAIN_LISTS.some((field) => isRuleChanged(rules, field));

  return (
    <SectionCard
      title={t('equipment.types.rules.title')}
      hint={t('equipment.types.rules.hint')}
      modified={RULE_LISTS.some((field) => isRuleChanged(rules, field)) || isRuleChanged(rules, 'genericDevices')}
      onReset={readOnly ? undefined : () => setDraft({ ...DEFAULT_APPLIANCE_RULES, ...Object.fromEntries(RULE_LISTS.map((field) => [field, [...DEFAULT_APPLIANCE_RULES[field]]])) })}
    >
      <ul className="cx-eq-rows">
        <li className="cx-eq-row">
          <span className="cx-eq-row__text">
            <span>{t('equipment.types.rules.generic')}</span>
            <span className="cx-eq-muted">{t('equipment.types.rules.genericHint')}</span>
          </span>
          <span className="cx-eq-row__control">
            <Switch checked={rules.genericDevices} disabled={readOnly} label={t('equipment.types.rules.generic')} onChange={(genericDevices) => change({ genericDevices })} />
          </span>
        </li>
      </ul>
      {listField('skippedPlatforms')}

      <details className="cx-pe-advanced" open={advancedChanged || undefined}>
        <summary>{t('equipment.types.rules.advanced')}</summary>
        <p className="cx-pe-hint">{t('equipment.types.rules.advancedHint')}</p>
        {DOMAIN_LISTS.map(listField)}
      </details>

      {moves ? (
        <div className="cx-pe-moves" role="status">
          <strong>{t('equipment.types.rules.preview')}</strong>
          {moves.appear.length > 0 ? <span>{t('equipment.types.rules.appear', { count: moves.appear.length, names: names(moves.appear.map((entry) => entry.name)) })}</span> : null}
          {moves.disappear.length > 0 ? <span>{t('equipment.types.rules.disappear', { count: moves.disappear.length, names: names(moves.disappear.map((entry) => entry.name)) })}</span> : null}
          {moves.appear.length + moves.disappear.length === 0 ? <span>{t('equipment.types.rules.noMoves')}</span> : null}
        </div>
      ) : null}
      {conflict ? <p className="cx-eq-warning" role="alert">{t('equipment.types.rules.conflict')}</p> : null}
      {store.saveFailed ? <p className="cx-eq-error" role="alert">{t('equipment.appliances.saveFailed')}</p> : null}
      {dirty ? (
        <div className="cx-pe-savebar__row">
          <span className="cx-pe-savebar__state">{t('equipment.types.rules.unsaved')}</span>
          <button type="button" className="ui-button" disabled={saving} onClick={() => setDraft(null)}>
            {t('equipment.types.discard')}
          </button>
          <button type="button" className="cx-eq-primary" disabled={saving || readOnly} onClick={() => void save()}>
            {t(saving ? 'equipment.types.saving' : 'equipment.save')}
          </button>
        </div>
      ) : null}
    </SectionCard>
  );
}
