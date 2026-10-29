import { useMemo, useState } from 'react';
import { CalendarHeart } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import { useEntity } from '../../../hooks/useHaEntities';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  daysUntilText,
  describeGlance,
  FAMILY_ENTITY_ID,
  kindIcon,
  parseIsoDate,
  readFamilyEvents,
  type FamilyEvent,
  type FamilyModel,
} from './familyModel';
import { GlanceButton } from './HomeGlance';

function FamilyRow({ event, meta }: { event: FamilyEvent; meta?: string }) {
  const Icon = kindIcon(event.kind);
  return (
    <li className="cx-people-item">
      <div className="cx-people-row cx-family-row">
        <span className="cx-family-row__icon" aria-hidden="true">
          <Icon size={18} strokeWidth={2} />
        </span>
        <span className="cx-people-row__label">
          <span className="cx-people-row__name cx-family-row__text">{event.text}</span>
          {meta ? <span className="cx-people-row__since">{meta}</span> : null}
        </span>
      </div>
    </li>
  );
}

function FamilySheet({ open, onClose, model }: { open: boolean; onClose: () => void; model: FamilyModel }) {
  const { t, formatDate } = useI18n();
  // "Tue, 3 November · in 5 days", or only the distance when the item had no date.
  const whenOf = (event: FamilyEvent) => {
    const date = parseIsoDate(event.date);
    const day = date ? formatDate(date, { weekday: 'short', day: 'numeric', month: 'long' }) : '';
    return [day, daysUntilText(event.daysUntil, t)].filter(Boolean).join(' · ');
  };
  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={t('homeGlance.family.sheetTitle')}
      icon={CalendarHeart}
      tone="heat"
      closeLabel={t('compact.nav.close')}
    >
      <div className="cx-detail">
        <section className="cx-detail-section" aria-label={t('homeGlance.family.today')}>
          <h3 className="cx-detail-section__title">{t('homeGlance.family.today')}</h3>
          {model.today.length > 0 ? (
            <ul className="cx-glance-rooms cx-family-list">
              {model.today.map((event, index) => (
                <FamilyRow key={`${event.date}-${index}`} event={event} />
              ))}
            </ul>
          ) : (
            <p className="cx-family-empty">{t('homeGlance.family.nothingToday')}</p>
          )}
        </section>
        {model.knowsUpcoming ? (
          <section className="cx-detail-section" aria-label={t('homeGlance.family.upcoming')}>
            <h3 className="cx-detail-section__title">{t('homeGlance.family.upcoming')}</h3>
            {model.upcoming.length > 0 ? (
              <ul className="cx-glance-rooms cx-family-list">
                {model.upcoming.map((event, index) => (
                  <FamilyRow key={`${event.date}-${index}`} event={event} meta={whenOf(event)} />
                ))}
              </ul>
            ) : (
              <p className="cx-family-empty">{t('homeGlance.family.nothingSoon')}</p>
            )}
          </section>
        ) : null}
      </div>
    </DetailSheet>
  );
}

/**
 * The family's day as a glance card: today's birthday, name day or
 * anniversary (and how many more), otherwise the next one and how far it is.
 * A tap lists today and the next thirty days. It reads the sensor itself,
 * since Home's states keep only the entities on Home's cards; it draws
 * nothing while the sensor is missing, so a house without it sees no card.
 */
export function HomeFamilyGlance() {
  const { t } = useI18n();
  const entity = useEntity(FAMILY_ENTITY_ID);
  const model = useMemo(() => readFamilyEvents(entity), [entity]);
  const [open, setOpen] = useState(false);
  if (!model) return null;
  const glance = describeGlance(model, t);
  return (
    <>
      <GlanceButton
        icon={CalendarHeart}
        title={t('homeGlance.family.title')}
        value={glance.value}
        detail={glance.detail}
        multiline
        label={t('homeGlance.family.open', { value: [glance.value, glance.detail].filter(Boolean).join(', ') })}
        onClick={() => setOpen(true)}
      />
      <FamilySheet open={open} onClose={() => setOpen(false)} model={model} />
    </>
  );
}
