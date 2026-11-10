import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { PROFILE_ICONS } from '../appliances/applianceBlocks';
import { useProfileText } from '../appliances/useProfileText';
import { ICON_NAMES } from '../profiles/profileCatalogue';
import type { ApplianceProfile, ProfileText } from '../profiles/profileTypes';
import { Field } from './editorParts';

/** A profile's name (in the language on screen), its icon and its place on the list. */

type Props = { draft: ApplianceProfile; onChange: (patch: Partial<ApplianceProfile>) => void };

/** The household's words for the language on screen, the other languages kept. */
export function useEditedText() {
  const { locale } = useI18n();
  return (current: ProfileText, value: string): ProfileText => ({ text: { ...('text' in current ? current.text : {}), [locale]: value } });
}

export function IdentitySection({ draft, onChange }: Props) {
  const { t } = useI18n();
  const text = useProfileText();
  const edited = useEditedText();
  return (
    <>
      <div className="cx-pe-grid">
        <Field label={t('equipment.types.identity.name')} hint={t('equipment.types.identity.nameHint')}>
          {(id) => <input id={id} className="cx-pe-input" value={text(draft.name)} maxLength={80} onChange={(event) => onChange({ name: edited(draft.name, event.target.value) })} />}
        </Field>
        <Field label={t('equipment.types.identity.order')} hint={t('equipment.types.identity.orderHint')}>
          {(id) => (
            <input
              id={id}
              className="cx-pe-input"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              value={draft.order}
              onChange={(event) => onChange({ order: Math.min(1000, Math.max(0, Math.round(Number(event.target.value) || 0))) })}
            />
          )}
        </Field>
      </div>
      <div className="cx-pe-field">
        <span className="cx-pe-field__label">{t('equipment.types.identity.icon')}</span>
        <div className="cx-pe-icons" role="group" aria-label={t('equipment.types.identity.icon')}>
          {ICON_NAMES.map((name) => {
            const Icon = PROFILE_ICONS[name];
            return (
              <button
                key={name}
                type="button"
                className="cx-pe-icon-choice"
                aria-pressed={draft.icon === name}
                aria-label={t(`equipment.types.icon.${name}` as TranslationKey)}
                title={t(`equipment.types.icon.${name}` as TranslationKey)}
                onClick={() => onChange({ icon: name })}
              >
                <Icon size={22} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
