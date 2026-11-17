import { useId, useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { markConsumableReplaced } from '../../../services/consumablesProtocol';
import { publishToast } from '../../shell/toastBus';
import type { BlockProps } from '../appliances/applianceBlocks';
import { profileIcon } from '../appliances/profileIcons';
import { useProfileText } from '../appliances/useProfileText';
import { consumableState, type ConsumableState, type ResolvedConsumable } from './consumableModel';
import { useConsumableTexts } from './useConsumableTexts';

/**
 * What the appliance has to replace or refill, one row each
 * (consumables/consumableModel.ts): where it stands, with a bar for what is
 * left. One kept by time has "Replaced", which anyone may press, with Undo
 * in the toast, and a date of its own for one replaced earlier. The dates
 * come back from the integration's sensor, so every screen shows them at
 * once.
 */

const MAX_BACK_DAYS = 730;
const toInputDate = (ms: number) => {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

type RowProps = {
  resolved: ResolvedConsumable;
  state: ConsumableState;
  now: number;
  onReplaced: (at?: Date) => Promise<void>;
};

function ConsumableRow({ resolved, state, now, onReplaced }: RowProps) {
  const { t, formatNumber } = useI18n();
  const text = useProfileText();
  const words = useConsumableTexts();
  const dateId = useId();
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState(() => toInputDate(now));
  const [busy, setBusy] = useState(false);
  const { consumable } = resolved;
  const name = text(consumable.label);
  const Icon = profileIcon(consumable.icon);

  let status: string;
  let detail: string | null = null;
  let left: number | null = null;
  if (state.measure === 'time') {
    if (state.level === 'unknown') status = t('equipment.consumables.unknown');
    else {
      status = words.timing(state, now);
      detail = words.replaced(state.replaced, now);
      left = state.left;
    }
    if (consumable.every) detail = [detail, words.every(consumable.every)].filter(Boolean).join(' · ');
  } else if (state.level === 'unknown') {
    status = t('equipment.consumables.sensor.unknown');
  } else if (state.value !== null) {
    const value = state.unit === '%' ? `${formatNumber(state.value)}%` : `${formatNumber(state.value)}${state.unit ? ` ${state.unit}` : ''}`;
    status = t(state.level === 'due' ? 'equipment.consumables.sensor.dueValue' : 'equipment.consumables.sensor.value', { value });
    left = state.percent === null ? null : state.percent / 100;
  } else {
    status = t(state.level === 'due' ? 'equipment.consumables.sensor.due' : 'equipment.consumables.sensor.ok');
  }

  const press = async (at?: Date) => {
    setBusy(true);
    await onReplaced(at);
    setBusy(false);
    setChoosing(false);
  };
  const earliest = toInputDate(now - MAX_BACK_DAYS * 24 * 60 * 60 * 1000);

  return (
    <li className="cx-eq-consumable" data-level={state.level}>
      <div className="cx-eq-consumable__head">
        <span className="cx-eq-consumable__icon" aria-hidden="true">
          <Icon size={18} />
        </span>
        <span className="cx-eq-consumable__text">
          <span className="cx-eq-consumable__name">{name}</span>
          <span className="cx-eq-consumable__status">{status}</span>
        </span>
        {consumable.every ? (
          <button type="button" className="ui-button" disabled={busy} onClick={() => void press()}>
            {t('equipment.consumables.replaced')}
          </button>
        ) : null}
      </div>
      {left !== null ? (
        <div className="cx-eq-consumable__bar" role="img" aria-label={t('equipment.consumables.barLabel', { name, percent: Math.round(left * 100) })}>
          <span style={{ width: `${Math.round(left * 100)}%` }} />
        </div>
      ) : null}
      {detail || consumable.every ? (
        <p className="cx-eq-consumable__detail">
          {detail}
          {consumable.every && !choosing ? (
            <button type="button" className="cx-eq-link" onClick={() => setChoosing(true)}>
              {t('equipment.consumables.replacedOther')}
            </button>
          ) : null}
        </p>
      ) : null}
      {choosing ? (
        <div className="cx-eq-consumable__when">
          <label htmlFor={dateId}>{t('equipment.consumables.when')}</label>
          <input id={dateId} className="cx-pe-input" type="date" value={chosen} min={earliest} max={toInputDate(now)} onChange={(event) => setChosen(event.target.value)} />
          <button
            type="button"
            className="cx-eq-primary"
            disabled={busy || !chosen}
            // Noon of that day where the screen is: the day stays the day chosen in any time zone nearby.
            onClick={() => void press(new Date(`${chosen}T12:00:00`))}
          >
            {t('equipment.save')}
          </button>
          <button type="button" className="ui-button" onClick={() => setChoosing(false)}>
            {t('equipment.cancel')}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function ConsumablesPanel({ appliance, states, callApi, consumableDates = {} }: BlockProps) {
  const { t } = useI18n();
  const text = useProfileText();
  const words = useConsumableTexts();
  const titleId = useId();
  if (appliance.consumables.length === 0) return null;
  const now = Date.now();

  const replace = async (resolved: ResolvedConsumable, at?: Date) => {
    const name = text(resolved.consumable.label);
    const key = `${appliance.id}:${resolved.consumable.id}`;
    const failed = () =>
      publishToast({ tone: 'failure', title: t('equipment.consumables.toast.failed', { name }), dedupeKey: `consumable-failed-${key}`, group: 'equipment-command' });
    if (!callApi) return void failed();
    try {
      await markConsumableReplaced(callApi, appliance.id, resolved.consumable.id, at ? { at } : {});
    } catch {
      return void failed();
    }
    publishToast({
      tone: 'success',
      title: at ? t('equipment.consumables.toast.markedOn', { name, date: words.day(at.getTime(), now) }) : t('equipment.consumables.toast.marked', { name }),
      dedupeKey: `consumable-marked-${key}`,
      group: 'equipment-command',
      action: {
        label: t('equipment.consumables.toast.undo'),
        run: () => {
          markConsumableReplaced(callApi, appliance.id, resolved.consumable.id, { undo: true }).catch(failed);
        },
      },
    });
  };

  return (
    <section className="cx-eq-panel" aria-labelledby={titleId} data-testid="appliance-consumables">
      <h2 id={titleId} className="cx-eq-panel__title">{t('equipment.consumables.title')}</h2>
      <ul className="cx-eq-consumables">
        {appliance.consumables.map((resolved) => (
          <ConsumableRow
            key={`${resolved.source}:${resolved.consumable.id}`}
            resolved={resolved}
            state={consumableState(resolved, appliance.id, consumableDates, states, now)}
            now={now}
            onReplaced={(at) => replace(resolved, at)}
          />
        ))}
      </ul>
    </section>
  );
}
