import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { AlertTriangle, Bell, CalendarHeart, Lightbulb, Play, Power, Sparkles, Thermometer, Video, type LucideIcon } from 'lucide-react';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import { useNotifications } from '../../context/NotificationProvider';
import type { HaArea } from '../../services/haAreas';
import { entityMapEquality, useEntity, useEntityStates } from '../../hooks/useHaEntities';
import { useLastKnownHomeStatus } from '../../hooks/useLastKnownHome';
import { useI18n } from '../../i18n/I18nProvider';
import { useLookPreferences } from '../../services/lookPreferences';
import type { WallTabletSettings } from '../../services/wallTabletSettings';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityState, HaEntityStateMap } from '../../types/ha';
import { toDisplayTemperature, weatherTemperatureUnit } from '../detail/weatherModel';
import { buildHomeView, selectHomeStates } from '../home/homeViewModel';
import { describeFamilyLine, FAMILY_ENTITY_ID, readFamilyEvents } from '../home/showcase/familyModel';
import { weatherConditionIcon, weatherConditionKey } from '../home/weatherCondition';
import { NowPlayingCard } from '../media/NowPlayingCard';
import { sceneFor } from '../weatherScene/sceneModel';
import { useMoon } from '../weatherScene/useMoon';
import { burnInOffset } from './idleModel';
import { ScreensaverBackdrop, useScreensaverPicture } from './ScreensaverBackdrop';
import { useStaleDataLabel } from './StaleDataMarker';
import { useMinuteClock } from './useMinuteClock';
import { useScreensaverPlayer } from './useScreensaverPlayer';
import '../../components/compact/compact.css';
import './tablet.css';

// How far the content wanders from the centre, in pixels, and how often.
const BURN_IN_AMPLITUDE = 28;
const BURN_IN_STEP_MS = 60_000;
// With reduced motion it jumps instead of gliding, so less often.
const BURN_IN_STEP_REDUCED_MS = 5 * 60_000;
const ATTENTION_SHOWN = 3;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(listener: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener?.('change', listener);
  return () => query.removeEventListener?.('change', listener);
}

function readReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}

type QuickButton = {
  entityId: string;
  name: string;
  icon: LucideIcon;
  /** Lights and switches have a state; scenes and scripts only run. */
  isOn: boolean | null;
  unavailable: boolean;
  label: string;
};

function friendlyName(entity: HaEntityState | undefined, entityId: string) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

function describeQuickButton(
  entityId: string,
  entity: HaEntityState | undefined,
  t: ReturnType<typeof useI18n>['t'],
): QuickButton {
  const domain = entityId.slice(0, entityId.indexOf('.'));
  const name = friendlyName(entity, entityId);
  const unavailable = !entity || entity.state === 'unavailable';
  if (domain === 'scene' || domain === 'script') {
    return {
      entityId,
      name,
      icon: domain === 'scene' ? Sparkles : Play,
      isOn: null,
      unavailable,
      label: t(domain === 'scene' ? 'detailDevices.home.activate' : 'detailDevices.home.run', { name }),
    };
  }
  const isOn = entity?.state === 'on';
  return {
    entityId,
    name,
    icon: domain === 'light' ? Lightbulb : Power,
    isOn,
    unavailable,
    label: t(isOn ? 'compact.home.turnOff' : 'compact.home.turnOn', { name }),
  };
}

export type ScreensaverProps = {
  settings: WallTabletSettings;
  sections: DashboardSection[];
  widgets: Widget[];
  areas: HaArea[];
  attentionItems: HomeAttentionItem[];
  isConnected: boolean;
  /** Draw the night layer over it (when Fully Kiosk does not dim the backlight itself). */
  dimmed: boolean;
  onWake: () => void;
  onQuickAction: (entityId: string) => Promise<unknown> | void;
  /** Home Assistant's services, for the player shown while music plays. */
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
  /** Absent when there is no baby camera or the owner did not want the button. */
  onOpenBaby?: () => void;
};

/**
 * The calm full-screen view of an idle wall tablet: a clock readable from
 * across the room, the date, the weather Home shows, the indoor temperature,
 * the family's day, what needs attention, and optionally a few scenes or
 * lights and the baby camera. A tap anywhere else, a key or the wake sensor
 * brings back the page underneath exactly as it was.
 */
export function Screensaver({
  settings,
  sections,
  widgets,
  areas,
  attentionItems,
  isConnected,
  dimmed,
  onWake,
  onQuickAction,
  callService,
  onOpenBaby,
}: ScreensaverProps) {
  const { t, formatDate, formatNumber } = useI18n();
  const { unreadCount } = useNotifications();
  const staleStatus = useLastKnownHomeStatus();
  const staleLabel = useStaleDataLabel(staleStatus.dataAt, staleStatus.isStale);
  const now = useMinuteClock();
  const reducedMotion = usePrefersReducedMotion();

  const quickKey = settings.quickEntityIds.join('\u0000');
  const quickIds = useMemo(() => (quickKey ? quickKey.split('\u0000') : []), [quickKey]);
  const selector = useCallback(
    (states: HaEntityStateMap) => {
      const selected = selectHomeStates(states, widgets, areas);
      for (const entityId of quickIds) {
        if (states[entityId]) selected[entityId] = states[entityId];
      }
      return selected;
    },
    [areas, quickIds, widgets],
  );
  const states = useEntityStates(selector, entityMapEquality);
  const view = useMemo(
    () =>
      buildHomeView({
        sections,
        widgets,
        states,
        areas,
        t,
        format: formatNumber,
        connection: isConnected ? 'connected' : 'offline',
      }),
    [areas, formatNumber, isConnected, sections, states, t, widgets],
  );

  // The same weather as Home's chip, in the unit the weather card is set to.
  const weather = view.weatherEntityId ? states[view.weatherEntityId] : undefined;
  const weatherKey = weatherConditionKey(weather?.state);
  const weatherTemperature =
    typeof weather?.rawAttributes?.temperature === 'number'
      ? toDisplayTemperature(weather.rawAttributes.temperature, weatherTemperatureUnit(weather), view.weatherUnit)
      : undefined;
  const WeatherIcon = weatherConditionIcon(weather?.state, states['sun.sun']?.state === 'below_horizon');
  const indoor = view.indoor ? [view.indoor.temperature, view.indoor.humidity].filter(Boolean).join(' · ') : '';
  // The family's day, from its own sensor: Home's states leave it out.
  const familyEntity = useEntity(settings.showFamily ? FAMILY_ENTITY_ID : null);
  const familyLine = useMemo(() => describeFamilyLine(readFamilyEvents(familyEntity), t), [familyEntity, t]);

  const quickButtons = quickIds.map((entityId) => describeQuickButton(entityId, states[entityId], t));
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const runQuickAction = (entityId: string) => {
    setPendingIds((current) => new Set(current).add(entityId));
    const release = () =>
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(entityId);
        return next;
      });
    Promise.resolve(onQuickAction(entityId)).finally(() => setTimeout(release, 600));
  };

  const clock = formatDate(now, { hour: '2-digit', minute: '2-digit' });
  const date = formatDate(now, { weekday: 'long', day: 'numeric', month: 'long' });
  // Still unless the owner asked for the walk (a screen that keeps an image).
  const step = Math.floor(now / (reducedMotion ? BURN_IN_STEP_REDUCED_MS : BURN_IN_STEP_MS));
  const offset = settings.movement ? burnInOffset(step, BURN_IN_AMPLITUDE) : null;

  // The picture behind it all: the photo of the day or the weather now.
  const [look] = useLookPreferences();
  const sunDown = states['sun.sun']?.state === 'below_horizon';
  const windSpeed = weather?.rawAttributes?.wind_speed;
  const windUnit = weather?.rawAttributes?.wind_speed_unit;
  const moon = useMoon(states);
  const sceneSpec = useMemo(
    () => sceneFor(weather?.state, sunDown, {
      windSpeed: typeof windSpeed === 'number' ? windSpeed : undefined,
      windUnit: typeof windUnit === 'string' ? windUnit : undefined,
      moon,
    }),
    [moon, sunDown, weather?.state, windSpeed, windUnit],
  );
  const picture = useScreensaverPicture(settings.backdrop, now, sceneSpec);

  // Focus comes here while it shows and goes back to where it was.
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  // While music plays its player takes the place of the weather and the home.
  const player = useScreensaverPlayer({ scope: settings.screensaverPlayer, isConnected, callService });

  const shownAttention = settings.showAttention ? attentionItems.slice(0, ATTENTION_SHOWN) : [];
  const moreAttention = settings.showAttention ? Math.max(0, attentionItems.length - ATTENTION_SHOWN) : 0;
  const hasFacts =
    (settings.showWeather && weather) ||
    (settings.showIndoor && indoor) ||
    (settings.showFamily && familyLine) ||
    settings.showAttention;

  return (
    <div
      ref={rootRef}
      className="cx-screensaver"
      data-layout={settings.layout}
      data-clock-size={settings.clockSize}
      data-weather-size={settings.weatherSize}
      data-clock-shade={settings.clockShade}
      data-movement={settings.movement || undefined}
      data-playing={player ? true : undefined}
      data-photo={picture.hasPicture || undefined}
      role="dialog"
      aria-modal="true"
      aria-label={t('wallTablet.screensaver.label')}
      tabIndex={-1}
      data-testid="wall-tablet-screensaver"
      onClick={onWake}
      onContextMenu={(event) => event.preventDefault()}
    >
      <ScreensaverBackdrop
        photoUrl={picture.photoUrl}
        scene={picture.scene}
        sceneMode={look.weatherScene === 'still' ? 'still' : 'animated'}
        glass={look.weatherGlass}
        // Under the night layer the weather holds still.
        paused={dimmed}
        onPhotoLoaded={picture.onPhotoLoaded}
      />
      <div
        className="cx-screensaver__content"
        style={offset ? ({ '--cx-shift-x': `${offset.x}px`, '--cx-shift-y': `${offset.y}px` } as CSSProperties) : undefined}
      >
        <div className="cx-screensaver__time">
          <time className="cx-screensaver__clock" dateTime={new Date(now).toISOString()}>
            {clock}
          </time>
          {settings.showDate ? (
            <p className="cx-screensaver__date">{date.charAt(0).toUpperCase() + date.slice(1)}</p>
          ) : null}
          {staleLabel ? <p className="cx-screensaver__stale">{staleLabel}</p> : null}
        </div>

        {player ? (
          <NowPlayingCard variant="screensaver" {...player} />
        ) : hasFacts ? (
          <div className="cx-screensaver__facts">
            {settings.showWeather && weather ? (
              // The weather is read from across the room like the clock, so it
              // is drawn in proportion with it (the size is a setting).
              <div className="cx-screensaver__weather" data-testid="wall-tablet-screensaver-weather">
                <WeatherIcon className="cx-screensaver__weather-icon" aria-hidden="true" />
                <span className="cx-screensaver__weather-text">
                  <span className="cx-screensaver__weather-value">
                    {weatherTemperature !== undefined ? `${formatNumber(weatherTemperature, { maximumFractionDigits: 0 })}°` : '–'}
                  </span>
                  <span className="cx-screensaver__weather-label">
                    {weatherKey ? t('compact.home.outsideCondition', { condition: t(weatherKey) }) : t('compact.home.outside')}
                  </span>
                </span>
              </div>
            ) : null}
            {settings.showIndoor && indoor ? (
              <div className="cx-screensaver__fact">
                <Thermometer className="cx-screensaver__fact-icon" aria-hidden="true" />
                <span className="cx-screensaver__fact-value">{indoor}</span>
                <span className="cx-screensaver__fact-label">{t('compact.home.inside')}</span>
              </div>
            ) : null}
            {settings.showFamily && familyLine ? (
              <div className="cx-screensaver__fact cx-screensaver__fact--family" data-testid="wall-tablet-screensaver-family">
                <CalendarHeart className="cx-screensaver__fact-icon" aria-hidden="true" />
                <span className="cx-screensaver__fact-value">{familyLine.value}</span>
                <span className="cx-screensaver__fact-label">{familyLine.label}</span>
              </div>
            ) : null}
            {settings.showAttention ? (
              <div className="cx-screensaver__attention" data-tone={attentionItems.length > 0 ? 'warning' : undefined}>
                <p className="cx-screensaver__attention-title">
                  {attentionItems.length > 0 ? (
                    <AlertTriangle className="cx-screensaver__attention-icon" aria-hidden="true" />
                  ) : null}
                  {attentionItems.length > 0
                    ? t('wallTablet.screensaver.attention', { count: attentionItems.length })
                    : t('wallTablet.screensaver.allGood')}
                </p>
                {shownAttention.length > 0 ? (
                  <ul className="cx-screensaver__attention-list">
                    {shownAttention.map((item) => (
                      <li key={item.id}>{item.title}</li>
                    ))}
                    {moreAttention > 0 ? <li>{t('wallTablet.screensaver.more', { count: moreAttention })}</li> : null}
                  </ul>
                ) : null}
                {unreadCount > 0 ? (
                  <p className="cx-screensaver__notifications">
                    <Bell className="cx-screensaver__attention-icon" aria-hidden="true" />
                    {t('wallTablet.screensaver.notifications', { count: unreadCount })}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {quickButtons.length > 0 || onOpenBaby ? (
          <div className="cx-screensaver__actions">
            {quickButtons.map((button) => {
              const Icon = button.icon;
              const busy = pendingIds.has(button.entityId);
              return (
                <button
                  key={button.entityId}
                  type="button"
                  className="cx-screensaver__action cx-tone"
                  data-tone={button.unavailable ? 'unavailable' : button.isOn ? 'light' : 'off'}
                  aria-label={button.label}
                  aria-pressed={button.isOn ?? undefined}
                  aria-busy={busy || undefined}
                  disabled={!isConnected || button.unavailable || busy}
                  onClick={(event) => {
                    // Used from the screensaver: the screen stays asleep.
                    event.stopPropagation();
                    runQuickAction(button.entityId);
                  }}
                >
                  <span className="cx-screensaver__action-icon" aria-hidden="true">
                    <Icon size={22} strokeWidth={2} />
                  </span>
                  <span className="cx-screensaver__action-name">{button.name}</span>
                </button>
              );
            })}
            {onOpenBaby ? (
              <button
                type="button"
                className="cx-screensaver__action cx-screensaver__action--baby"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenBaby();
                }}
              >
                <span className="cx-screensaver__action-icon" aria-hidden="true">
                  <Video size={22} strokeWidth={2} />
                </span>
                <span className="cx-screensaver__action-name">{t('compact.nav.babyLive')}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <p className="cx-screensaver__hint">{t('wallTablet.screensaver.wakeHint')}</p>
      {dimmed ? <div className="cx-night-dim" data-testid="wall-tablet-night-dim" aria-hidden="true" /> : null}
    </div>
  );
}
