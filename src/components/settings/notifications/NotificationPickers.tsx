import { useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { NotificationRecipients } from '../../../services/notificationRulesProtocol';
import { filterCandidates, type EntityCandidate } from './notificationRulesModel';

// Enough to scroll through without drawing hundreds of rows; a search finds the rest.
const VISIBLE_CANDIDATES = 60;

const ROW_CLASS =
  'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-[color:var(--ui-fill-tertiary)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50';
const CHECKBOX_CLASS = 'h-5 w-5 shrink-0 accent-[color:var(--ui-accent-strong)]';

function toggle(list: readonly string[], id: string, checked: boolean) {
  return checked ? [...list, id] : list.filter((item) => item !== id);
}

/** A searchable list of entities with a checkbox each; the chosen ones first. */
export function EntityPicker({
  label,
  candidates,
  selected,
  onChange,
}: {
  label: string;
  candidates: EntityCandidate[];
  selected: readonly string[];
  onChange: (entities: string[]) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const searchId = useId();
  const matches = useMemo(() => {
    const found = filterCandidates(candidates, query);
    const chosen = found.filter((candidate) => selected.includes(candidate.id));
    const others = found.filter((candidate) => !selected.includes(candidate.id));
    return [...chosen, ...others];
  }, [candidates, query, selected]);
  const visible = matches.slice(0, Math.max(VISIBLE_CANDIDATES, selected.length));
  const hidden = matches.length - visible.length;

  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 flex w-full items-baseline justify-between gap-3 text-sm font-semibold">
        <span>{label}</span>
        <span className="text-xs font-normal text-[color:var(--ui-text-secondary)]">
          {t('settings.notifications.editor.selected', { count: selected.length })}
        </span>
      </legend>
      <label htmlFor={searchId} className="sr-only">
        {t('settings.notifications.editor.search')}
      </label>
      <div className="relative">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-tertiary)]" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('settings.notifications.editor.search')}
          className="ui-input h-11 w-full rounded-xl pl-9 pr-3 text-sm outline-none"
        />
      </div>
      {visible.length === 0 ? (
        <p className="mt-3 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.editor.noEntities')}</p>
      ) : (
        <ul className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-[color:var(--ui-border)] p-1">
          {visible.map((candidate) => (
            <li key={candidate.id}>
              <label className={ROW_CLASS}>
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={selected.includes(candidate.id)}
                  onChange={(event) => onChange(toggle(selected, candidate.id, event.target.checked))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{candidate.name}</span>
                  <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">{candidate.detail}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 ? (
        <p className="mt-2 text-xs text-[color:var(--ui-text-secondary)]">
          {t('settings.notifications.editor.moreEntities', { count: hidden })}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * Who receives: the people of the house (each on every phone with the
 * companion app) and the devices that belong to nobody, like a wall tablet.
 */
export function RecipientsPicker({
  recipients,
  selected,
  onChange,
}: {
  recipients: NotificationRecipients;
  selected: readonly string[];
  onChange: (recipients: string[]) => void;
}) {
  const { t } = useI18n();
  const deviceName = (id: string) => recipients.devices.find((device) => device.id === id)?.name ?? id;
  // A device is listed on its own when it belongs to nobody, or when a rule
  // already names it directly.
  const devices = recipients.devices.filter((device) => device.person === null || selected.includes(device.id));
  const unknown = selected.filter(
    (id) => !recipients.people.some((person) => person.id === id) && !recipients.devices.some((device) => device.id === id),
  );

  if (recipients.people.length === 0 && recipients.devices.length === 0 && unknown.length === 0) {
    return <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('settings.notifications.editor.noRecipients')}</p>;
  }
  return (
    <ul className="rounded-xl border border-[color:var(--ui-border)] p-1">
      {recipients.people.map((person) => (
        <li key={person.id}>
          <label className={ROW_CLASS}>
            <input
              type="checkbox"
              className={CHECKBOX_CLASS}
              checked={selected.includes(person.id)}
              disabled={person.services.length === 0 && !selected.includes(person.id)}
              onChange={(event) => onChange(toggle(selected, person.id, event.target.checked))}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{person.name}</span>
              <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">
                {person.services.length > 0
                  ? person.services.map(deviceName).join(', ')
                  : t('settings.notifications.editor.noApp')}
              </span>
            </span>
          </label>
        </li>
      ))}
      {[...devices.map((device) => ({ id: device.id, name: device.name })), ...unknown.map((id) => ({ id, name: id }))].map(
        (device) => (
          <li key={device.id}>
            <label className={ROW_CLASS}>
              <input
                type="checkbox"
                className={CHECKBOX_CLASS}
                checked={selected.includes(device.id)}
                onChange={(event) => onChange(toggle(selected, device.id, event.target.checked))}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{device.name}</span>
                <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">
                  {t('settings.notifications.editor.device')}
                </span>
              </span>
            </label>
          </li>
        ),
      )}
    </ul>
  );
}
