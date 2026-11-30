import { memo, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Lightbulb, LightbulbOff, Power, SlidersHorizontal } from 'lucide-react';
import { announcePolite } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Widget } from '../../../types/dashboardModels';
import { publishToast } from '../../shell/toastBus';
import type { HomeTile } from '../homeViewModel';
import type { TileConnection } from '../tileModel';
import type { LightsPanelModel } from './lightsModel';

// How long a press has to last to open the light's detail instead.
const LONG_PRESS_MS = 500;
// A finger that moves this far is scrolling, not pressing.
const LONG_PRESS_SLOP_PX = 10;
// With more lights than fit in FOLDED_ROWS rows of cards (and at least
// SHOWN_LIGHTS), only the first rooms show until asked: as many as it takes
// to fill those rows. A phone keeps six; a wide screen shows far more.
const SHOWN_LIGHTS = 6;
const FOLDED_ROWS = 2;
// The narrowest a card gets (with the gap), as in showcase.css: used only to
// guess how many fit on a row.
const CARD_SLOT_PX = 168;

export type LightsActions = {
  connection: TileConnection;
  // `hasCard`: a Home card stands for the light, so it switches and opens
  // like that tile; otherwise through its entity.
  onToggle: (widget: Widget, hasCard: boolean, isOn: boolean) => void;
  onOpen: (widget: Widget, hasCard: boolean) => void;
};

/**
 * Presses that last: after LONG_PRESS_MS the long press runs and the click that
 * ends it is swallowed. A right click (or the context menu a touch screen
 * raises on a long press) does the same.
 */
function useLongPress(onLongPress: () => void) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    startRef.current = null;
  };
  const fire = () => {
    clear();
    firedRef.current = true;
    onLongPress();
  };
  return {
    handlers: {
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        firedRef.current = false;
        clear();
        startRef.current = { x: event.clientX, y: event.clientY };
        timerRef.current = window.setTimeout(fire, LONG_PRESS_MS);
      },
      onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
        const start = startRef.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP_PX) clear();
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onContextMenu: (event: { preventDefault: () => void }) => {
        event.preventDefault();
        if (!firedRef.current) fire();
      },
    },
    // True once for the click that ends a long press.
    consumeClick: () => {
      if (!firedRef.current) return false;
      firedRef.current = false;
      return true;
    },
  };
}

// How many lights the panel shows folded, from its width: two rows' worth of
// cards. Without a measurement (the first render, tests) it stays SHOWN_LIGHTS.
function useFoldedLights(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [shown, setShown] = useState(SHOWN_LIGHTS);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof ResizeObserver === 'undefined') return undefined;
    const update = (width: number) => {
      const perRow = Math.max(1, Math.floor(width / CARD_SLOT_PX));
      setShown(Math.max(SHOWN_LIGHTS, perRow * FOLDED_ROWS));
    };
    update(element.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return shown;
}

// One light: a large toggle, with its brightness under the name and as a bar;
// a long press or the side button opens its detail (brightness, colour).
const LightButton = memo(function LightButton({
  tile,
  brightness,
  hasCard,
  actions,
  context,
}: {
  tile: HomeTile;
  brightness?: number;
  hasCard: boolean;
  actions: LightsActions;
  // The room, said before the status when the light is shown outside it.
  context?: string;
}) {
  const { t } = useI18n();
  const statusId = useId();
  const { presentation, widget } = tile;
  const longPress = useLongPress(() => actions.onOpen(widget, hasCard));
  const busy = presentation.command === 'pending' || presentation.command === 'slow';
  const unavailable = presentation.unavailable;
  const canToggle = Boolean(presentation.toggle) && !unavailable && actions.connection !== 'offline';
  const tone = presentation.command === 'failed' ? 'warning' : unavailable ? 'unavailable' : presentation.isOn ? 'light' : 'off';
  const Icon = presentation.isOn ? Lightbulb : widget.kind === 'switch' ? Power : LightbulbOff;

  return (
    <div className="cx-light cx-tone" data-tone={tone} aria-busy={busy || undefined}>
      <button
        type="button"
        className="cx-light__toggle"
        aria-pressed={canToggle ? presentation.isOn : undefined}
        aria-describedby={statusId}
        aria-label={t(presentation.isOn ? 'homeLights.turnOff' : 'homeLights.turnOn', { name: presentation.name })}
        disabled={!canToggle}
        onClick={() => {
          if (longPress.consumeClick()) return;
          actions.onToggle(widget, hasCard, presentation.isOn);
        }}
        {...longPress.handlers}
      >
        <span className="cx-light__icon" aria-hidden="true">
          <Icon size={20} strokeWidth={2} />
        </span>
        <span className="cx-light__text">
          <span className="cx-light__name">{presentation.name}</span>
          <span id={statusId} className="cx-light__status">
            {context ? `${context} · ${presentation.status}` : presentation.status}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="cx-light__more"
        aria-label={t('homeLights.details', { name: presentation.name })}
        onClick={() => actions.onOpen(widget, hasCard)}
      >
        <SlidersHorizontal size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {brightness !== undefined ? (
        <span className="cx-light__level" style={{ '--cx-light-level': `${brightness}%` } as CSSProperties} aria-hidden="true" />
      ) : null}
    </div>
  );
});

/**
 * Every light Home Assistant knows, by room (rooms with a light on first,
 * then Home's rooms), one tap each; how many are on; and "all off",
 * whose toast offers to turn the same lights back on. The commands go through
 * the board's coordinator (onSetPower), so each light shows pending, slow and
 * failed like its tile.
 */
export const LightsPanel = memo(function LightsPanel({
  model,
  actions,
  onSetPower,
  compact = false,
}: {
  model: LightsPanelModel;
  actions: LightsActions;
  onSetPower: (widgets: Widget[], on: boolean) => void;
  // A phone: folded, the panel shows only the lights that are on, each with
  // its room, and every light by room once asked.
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const shownLights = useFoldedLights(sectionRef, model.total > 0);
  if (model.total === 0) return null;
  let shownRooms = 0;
  for (let visible = 0; shownRooms < model.rooms.length && visible < shownLights; shownRooms += 1) {
    visible += model.rooms[shownRooms]!.lights.length;
  }
  // Folding has to hide more than a couple of lights to be worth a button.
  const collapsible = compact ? model.on < model.total : model.total > shownLights + 2 && shownRooms < model.rooms.length;
  const onlyOn = compact && collapsible && !expanded;
  const rooms = collapsible && !expanded ? model.rooms.slice(0, shownRooms) : model.rooms;
  const hiddenOn = model.rooms.slice(shownRooms).reduce((sum, room) => sum + room.on, 0);
  const offline = actions.connection === 'offline';

  const turnAllOff = () => {
    const widgets = model.onWidgets;
    if (widgets.length === 0) return;
    onSetPower(widgets, false);
    const title = t('homeLights.allOff.toast', { count: widgets.length });
    const shown = publishToast({
      tone: 'info',
      title,
      dedupeKey: `home-lights-all-off:${Date.now()}`,
      action: { label: t('homeLights.undo'), run: () => onSetPower(widgets, true) },
    });
    // Without the shell's toasts (a page drawn on its own), still say it.
    if (!shown) announcePolite(title);
  };

  return (
    <section
      ref={sectionRef}
      className="cx-lights"
      data-compact={compact || undefined}
      aria-labelledby="cx-home-lights"
      data-testid="home-lights"
    >
      <div className="cx-lights__header">
        <h2 id="cx-home-lights" className="cx-lights__title">
          {t('homeLights.title')}
        </h2>
        <span className="cx-lights__count">
          {model.on > 0 ? t('homeLights.count', { on: model.on, total: model.total }) : t('homeLights.allOffState')}
        </span>
        {model.on > 0 ? (
          <button type="button" className="cx-lights__all-off" onClick={turnAllOff} disabled={offline}>
            <LightbulbOff size={16} strokeWidth={2} aria-hidden="true" />
            {t('homeLights.allOff')}
          </button>
        ) : null}
      </div>
      {onlyOn ? (
        model.on > 0 ? (
          <ul className="cx-lights__list cx-lights__list--on">
            {model.rooms.flatMap((room) =>
              room.lights
                .filter((light) => light.tile.presentation.isOn)
                .map((light) => (
                  <li key={light.tile.widget.id}>
                    <LightButton tile={light.tile} brightness={light.brightness} hasCard={light.hasCard} actions={actions} context={room.title} />
                  </li>
                )),
            )}
          </ul>
        ) : null
      ) : (
        <div className="cx-lights__rooms">
          {rooms.map((room) => {
            const roomTitleId = `cx-lights-room-${room.id || 'none'}`;
            return (
              <div
                key={room.id || 'none'}
                className="cx-lights__room"
                role="group"
                aria-labelledby={roomTitleId}
                // Rooms share a row in proportion to their lights (showcase.css).
                style={{ '--cx-room-lights': room.lights.length } as CSSProperties}
              >
                <h3 id={roomTitleId} className="cx-lights__room-title">
                  {room.title}
                </h3>
                <ul className="cx-lights__list">
                  {room.lights.map((light) => (
                    <li key={light.tile.widget.id}>
                      <LightButton tile={light.tile} brightness={light.brightness} hasCard={light.hasCard} actions={actions} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {collapsible ? (
        <button type="button" className="cx-lights__more-rooms" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          {expanded ? t('homeLights.showLess') : t('homeLights.showAll', { count: model.total })}
          {/* A light left on in a folded room is still said. */}
          {!expanded && !compact && hiddenOn > 0 ? (
            <span className="cx-lights__more-on">{` · ${t('homeLights.hiddenOn', { count: hiddenOn })}`}</span>
          ) : null}
        </button>
      ) : null}
      {onlyOn ? null : <p className="cx-lights__hint">{t('homeLights.holdHint')}</p>}
    </section>
  );
});
