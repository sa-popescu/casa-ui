import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { isSafePattern } from '../profiles/compileProfile';
import type { DeviceCondition, EntityCategoryName, EntitySelector } from '../profiles/profileTypes';
import { patternOfWords, wordsOfPattern, type HouseOptions } from './editorModel';
import { Field, PickMany, useDomainLabel } from './editorParts';

/**
 * One condition of a profile's recognition rules, or one entity selector of
 * a slot, edited by picking from what the house has. Names are matched by
 * words ("clean, curăță": any of them, whatever the case or the accents);
 * a pattern that says more than words is shown as it is and checked.
 */

const CATEGORIES: readonly EntityCategoryName[] = ['none', 'config', 'diagnostic'];
const CATEGORY_KEYS: Record<EntityCategoryName, TranslationKey> = {
  none: 'equipment.types.category.none',
  config: 'equipment.types.category.config',
  diagnostic: 'equipment.types.category.diagnostic',
};

const splitWords = (text: string) => text.split(',').map((word) => word.trim()).filter(Boolean);

/** Words separated by commas, kept as typed while typing; an advanced pattern is edited as it is. */
function NameMatchInput({ id, pattern, onChange }: { id: string; pattern: string | undefined; onChange: (pattern: string | undefined) => void }) {
  const words = pattern === undefined ? [] : wordsOfPattern(pattern);
  const advanced = words === null;
  const shown = advanced ? pattern ?? '' : words.join(', ');
  const [text, setText] = useState(shown);
  const meansSame = advanced ? text === pattern : patternOfWords(splitWords(text)) === (pattern ?? '');
  // The pattern changed from outside (a reset, another row): show that.
  useEffect(() => {
    if (!meansSame) setText(shown);
    // Only when the stored pattern changes; typing is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pattern]);
  return (
    <input
      id={id}
      className="cx-pe-input"
      value={text}
      aria-invalid={pattern !== undefined && !isSafePattern(pattern)}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onChange={(event) => {
        const value = event.target.value;
        setText(value);
        if (advanced) onChange(value || undefined);
        else onChange(patternOfWords(splitWords(value)) || undefined);
      }}
    />
  );
}

type SelectorFieldsProps = { selector: EntitySelector; options: HouseOptions; onChange: (selector: EntitySelector) => void };

export function SelectorFields({ selector, options, onChange }: SelectorFieldsProps) {
  const { t } = useI18n();
  const domainLabel = useDomainLabel();
  const set = <K extends keyof EntitySelector>(field: K, value: EntitySelector[K] | undefined) => {
    const next = { ...selector };
    if (value === undefined || (Array.isArray(value) && value.length === 0)) delete next[field];
    else next[field] = value;
    onChange(next);
  };
  const advanced = selector.name !== undefined && wordsOfPattern(selector.name) === null;
  return (
    <div className="cx-pe-grid">
      <PickMany label={t('equipment.types.selector.domain')} values={selector.domain ?? []} options={options.domains} optionLabel={domainLabel} onChange={(values) => set('domain', values)} />
      <PickMany label={t('equipment.types.selector.deviceClass')} values={selector.deviceClass ?? []} options={options.deviceClasses} onChange={(values) => set('deviceClass', values)} />
      <PickMany
        label={t('equipment.types.selector.category')}
        values={selector.category ?? []}
        options={CATEGORIES}
        optionLabel={(value) => t(CATEGORY_KEYS[value as EntityCategoryName])}
        onChange={(values) => set('category', values as EntityCategoryName[])}
      />
      <Field
        label={t(advanced ? 'equipment.types.selector.pattern' : 'equipment.types.selector.name')}
        hint={t(advanced ? 'equipment.types.selector.patternHint' : 'equipment.types.selector.nameHint')}
      >
        {(id) => <NameMatchInput id={id} pattern={selector.name} onChange={(pattern) => set('name', pattern)} />}
      </Field>
    </div>
  );
}

type ConditionKind = 'entity' | 'text' | 'platform';

const kindOf = (condition: DeviceCondition): ConditionKind => ('entity' in condition ? 'entity' : 'text' in condition ? 'text' : 'platform');

/** A condition that already holds for something, so a new row is never empty. */
export function newCondition(options: HouseOptions, kind: ConditionKind = 'entity'): DeviceCondition {
  if (kind === 'text') return { text: '' };
  if (kind === 'platform') return { platform: options.platforms.slice(0, 1) };
  return { entity: { domain: [options.domains.includes('switch') ? 'switch' : options.domains[0] ?? 'switch'] } };
}

type ConditionRowProps = {
  condition: DeviceCondition;
  options: HouseOptions;
  onChange: (condition: DeviceCondition) => void;
  // The row's own buttons (remove, strength), after the kind.
  actions?: ReactNode;
};

export function ConditionRow({ condition, options, onChange, actions }: ConditionRowProps) {
  const { t } = useI18n();
  const kind = kindOf(condition);
  return (
    <div className="cx-pe-condition">
      <div className="cx-pe-condition__head">
        <select
          className="cx-pe-input"
          aria-label={t('equipment.types.condition.kind')}
          value={kind}
          onChange={(event) => onChange(newCondition(options, event.target.value as ConditionKind))}
        >
          <option value="entity">{t('equipment.types.condition.entity')}</option>
          <option value="text">{t('equipment.types.condition.text')}</option>
          <option value="platform">{t('equipment.types.condition.platform')}</option>
        </select>
        {actions}
      </div>
      {'entity' in condition ? (
        <>
          <SelectorFields selector={condition.entity} options={options} onChange={(entity) => onChange({ ...condition, entity })} />
          <label className="cx-pe-check">
            <input type="checkbox" checked={condition.includeHidden === true} onChange={(event) => onChange(event.target.checked ? { entity: condition.entity, includeHidden: true } : { entity: condition.entity })} />
            {t('equipment.types.condition.includeHidden')}
          </label>
        </>
      ) : 'text' in condition ? (
        <Field
          label={t(wordsOfPattern(condition.text) === null ? 'equipment.types.selector.pattern' : 'equipment.types.condition.textWords')}
          hint={t(wordsOfPattern(condition.text) === null ? 'equipment.types.selector.patternHint' : 'equipment.types.condition.textHint')}
        >
          {(id) => <NameMatchInput id={id} pattern={condition.text || undefined} onChange={(pattern) => onChange({ text: pattern ?? '' })} />}
        </Field>
      ) : (
        <PickMany label={t('equipment.types.condition.platformList')} values={condition.platform} options={options.platforms} onChange={(platform) => onChange({ platform })} />
      )}
    </div>
  );
}

/** A condition in a few words, for summaries and for the match explanations. */
export function useConditionText() {
  const { t } = useI18n();
  const words = (pattern: string) => wordsOfPattern(pattern)?.join(', ') ?? pattern;
  return (condition: DeviceCondition): string => {
    if ('text' in condition) return t('equipment.types.says.text', { words: words(condition.text) });
    if ('platform' in condition) return t('equipment.types.says.platform', { names: condition.platform.join(', ') });
    const { domain, deviceClass, category, name } = condition.entity;
    const parts = [
      domain?.join(' / '),
      deviceClass ? t('equipment.types.says.deviceClass', { names: deviceClass.join(' / ') }) : undefined,
      category ? category.map((value) => t(CATEGORY_KEYS[value])).join(' / ') : undefined,
      name ? t('equipment.types.says.named', { words: words(name) }) : undefined,
    ].filter(Boolean);
    return t('equipment.types.says.entity', { what: parts.join(', ') });
  };
}
