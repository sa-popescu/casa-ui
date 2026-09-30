import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CloudSun,
  Eye,
  EyeOff,
  Minus,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Star,
  Thermometer,
  Users,
  Video,
} from 'lucide-react';
import { announcePolite, LinkButton, SectionHeader, StatusChip, Switch, Tile, TileGrid } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { CompactAvatar } from '../shell/CompactNavigation';
import { ActivityBellButton } from '../shell/ShellActivity';
import { buildHomeView, createHomeTileCache, selectHomeStates, type HomeGroup, type HomeTile } from './homeViewModel';
import { HomeSearch } from './HomeSearch';
import { PeopleSheet } from './PeopleSheet';
import { shouldOpenSearchFromShortcut } from './searchShortcut';
import type { TileConnection, TileToggle } from './tileModel';
import { weatherConditionIcon, weatherConditionKey } from './weatherCondition';
import { toDisplayTemperature, weatherTemperatureUnit } from '../detail/weatherModel';
import './search.css';
import '../shell/shell.css';
import './home.css';

export type CompactHomeEditing = {
  canEdit: boolean;
  isEditing: boolean;
  isBusy: boolean;
  hasUnsavedChanges: boolean;
  statusLabel?: string;
  onEnter: () => void;
  onDone: () => void;
  onDiscard: () => void;
  onRegenerate?: () => void;
  onUpdateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  onRemoveWidget: (id: string) => void;
  // Opens the full card settings (entity, codes, labels) for one tile.
  onConfigureWidget?: (id: string) => void;
  // Opens the weather settings (service, unit, forecast).
  onConfigureWeather?: () => void;
};

export type CompactHomeProps = {
  sections: DashboardSection[];
  widgets: Widget[];
  states: MockEntityStateMap;
  areas: HaArea[];
  hiddenEntityIds?: ReadonlySet<string>;
  // Home Assistant's connection: tiles wait while loading, never toggle offline.
  connection?: TileConnection;
  isPhone: boolean;
  // "Sălaj 261 · Etaj 9": where this Home is. Phones show it under the title.
  placeLabel?: string;
  attentionItems: HomeAttentionItem[];
  activityBadge: number;
  user: { name: string; avatarUrl?: string; onOpen: () => void };
  editing: CompactHomeEditing;
  onToggleTile: (widget: Widget) => void;
  onOpenTile: (widget: Widget) => void;
  onClimateStep: (widget: Widget, nextSetpoint: number) => void;
  onOpenRoom: (areaId: string | null) => void;
  onOpenActivity: () => void;
  // Absent when this installation has no baby camera set up.
  onOpenBaby?: () => void;
  onOpenWeather: () => void;
};

// The set point with a step either way. The new value is said once, through
// the app's one live region, when a step is taken; a live region on every
// stepper would also speak each time Home Assistant reports a change.
function ClimateStepper({ tile, onStep }: { tile: HomeTile; onStep: (widget: Widget, next: number) => void }) {
  const { t, formatNumber } = useI18n();
  const setpoint = tile.presentation.setpoint;
  if (setpoint === undefined) return null;
  const step = tile.presentation.setpointStep && tile.presentation.setpointStep > 0 ? tile.presentation.setpointStep : 0.5;
  const { setpointMin, setpointMax } = tile.presentation;
  const degrees = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`;
  const stepTo = (next: number) => {
    onStep(tile.widget, next);
    announcePolite(t('compact.home.setpointAnnounce', { name: tile.presentation.name, value: degrees(next) }));
  };
  return (
    <>
      <button
        type="button"
        className="cx-stepper-button"
        aria-label={t('compact.home.setpointDown', { name: tile.presentation.name })}
        disabled={setpointMin !== undefined && setpoint - step < setpointMin}
        onClick={() => stepTo(setpoint - step)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <span className="cx-stepper-value">{degrees(setpoint)}</span>
      <button
        type="button"
        className="cx-stepper-button"
        aria-label={t('compact.home.setpointUp', { name: tile.presentation.name })}
        disabled={setpointMax !== undefined && setpoint + step > setpointMax}
        onClick={() => stepTo(setpoint + step)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </>
  );
}

// What the icon does, said the way it happens: "Turn off" would read as
// "unlock" on a lock or say nothing about a cover or a player.
function toggleLabelKey(toggle: TileToggle, isOn: boolean, moving = false, entityId = ''): TranslationKey {
  switch (toggle) {
    case 'media':
      return isOn ? 'compact.home.pause' : 'compact.home.play';
    case 'cover':
    case 'valve':
      // Something on its way stops on a tap; reversing it is two taps away.
      if (moving) return 'detailDevices.home.stop';
      return isOn ? 'compact.home.coverClose' : 'compact.home.coverOpen';
    case 'vacuum':
      return isOn ? 'compact.home.vacuumPause' : 'compact.home.vacuumStart';
    case 'siren':
      return 'detailDevices.home.silence';
    case 'run': {
      const domain = entityId.split('.')[0];
      return domain === 'scene' ? 'detailDevices.home.activate' : domain === 'script' ? 'detailDevices.home.run' : 'detailDevices.home.press';
    }
    default:
      return isOn ? 'compact.home.turnOff' : 'compact.home.turnOn';
  }
}

// What a tile needs from the page drawing it. Rooms draws its devices with
// this same component, so both pages switch and describe them alike.
export type TileActions = Pick<CompactHomeProps, 'connection' | 'onToggleTile' | 'onOpenTile' | 'onClimateStep'>;

// Memoized: with the tile objects the view model keeps between builds and
// actions that keep their identity, an update about one device redraws that
// device's tile only.
export const TileFor = memo(function TileFor({
  tile,
  props,
  context,
  narrow = false,
}: {
  tile: HomeTile;
  props: TileActions;
  // Shown before the status in the summary rows ("Kitchen · On").
  context?: string;
  // One column even when the tile is wide in its room ("On now").
  narrow?: boolean;
}) {
  const { t } = useI18n();
  const { presentation, widget } = tile;
  const wide = tile.wide && !narrow;
  const status = context ? `${context} · ${presentation.status}` : presentation.status;
  return (
    <Tile
      name={presentation.name}
      status={status}
      icon={presentation.icon}
      tone={presentation.tone}
      wide={wide}
      // Running a scene is an action, not a state: no pressed/unpressed.
      isOn={presentation.toggle && presentation.toggle !== 'run' ? presentation.isOn : undefined}
      onToggle={presentation.toggle && props.connection !== 'offline' ? () => props.onToggleTile(widget) : undefined}
      busy={presentation.command === 'pending' || presentation.command === 'slow'}
      toggleLabel={t(toggleLabelKey(presentation.toggle, presentation.isOn, presentation.moving, widget.entityId), { name: presentation.name })}
      onOpen={() => props.onOpenTile(widget)}
      openLabel={t('compact.home.openDetail', { name: presentation.name, status })}
      trailing={
        wide && widget.kind === 'climate'
          ? <ClimateStepper tile={tile} onStep={props.onClimateStep} />
          : wide && presentation.value
            ? <span>{presentation.value}</span>
            : undefined
      }
    />
  );
});

function EditRow({
  tile,
  index,
  count,
  siblings,
  editing,
}: {
  tile: HomeTile;
  index: number;
  count: number;
  siblings: HomeTile[];
  editing: CompactHomeEditing;
}) {
  const { t } = useI18n();
  const { widget, presentation } = tile;
  const Icon = presentation.icon;

  const swapWith = (other: HomeTile | undefined) => {
    if (!other) return;
    const own = widget.layout;
    const theirs = other.widget.layout;
    editing.onUpdateWidget(widget.id, (current) => ({ ...current, layout: { ...current.layout, x: theirs.x, y: theirs.y } }));
    editing.onUpdateWidget(other.widget.id, (current) => ({ ...current, layout: { ...current.layout, x: own.x, y: own.y } }));
  };

  return (
    <li className="cx-edit-row">
      <span className="cx-edit-row__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>
      <span className="cx-edit-row__name">{presentation.name}</span>
      <span className="cx-edit-row__controls">
        <button
          type="button"
          className="cx-edit-button"
          disabled={index === 0}
          onClick={() => swapWith(siblings[index - 1])}
          aria-label={t('compact.edit.moveUp', { name: presentation.name })}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-edit-button"
          disabled={index === count - 1}
          onClick={() => swapWith(siblings[index + 1])}
          aria-label={t('compact.edit.moveDown', { name: presentation.name })}
        >
          <ArrowDown size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-edit-button"
          aria-pressed={Boolean(widget.isFavorite)}
          onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, isFavorite: !current.isFavorite }))}
          aria-label={t(widget.isFavorite ? 'compact.edit.unpin' : 'compact.edit.pin', { name: presentation.name })}
        >
          <Star size={16} aria-hidden="true" fill={widget.isFavorite ? 'currentColor' : 'none'} />
        </button>
        <label className="cx-edit-wide">
          <span className="cx-edit-wide__text">{t('compact.edit.wide')}</span>
          <Switch
            checked={tile.wide}
            onChange={(checked) => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactWide: checked }))}
            label={t('compact.edit.wideFor', { name: presentation.name })}
          />
        </label>
        {editing.onConfigureWidget ? (
          <button
            type="button"
            className="cx-edit-button"
            onClick={() => editing.onConfigureWidget?.(widget.id)}
            aria-label={t('compact.edit.configure', { name: presentation.name })}
          >
            <Settings2 size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="cx-edit-button"
          onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactHidden: true }))}
          aria-label={t('compact.edit.hide', { name: presentation.name })}
        >
          <EyeOff size={16} aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}

// Edit mode only: the cards the owner hid, each with a way back.
function HiddenGroup({ tiles, editing }: { tiles: HomeTile[]; editing: CompactHomeEditing }) {
  const { t } = useI18n();
  return (
    <section className="cx-home-group" aria-labelledby="cx-group-hidden">
      <SectionHeader id="cx-group-hidden" title={t('compact.edit.hiddenTitle')} meta={String(tiles.length)} />
      <ul className="cx-edit-list">
        {tiles.map(({ widget, presentation }) => {
          const Icon = presentation.icon;
          return (
            <li key={widget.id} className="cx-edit-row">
              <span className="cx-edit-row__icon" aria-hidden="true">
                <Icon size={16} strokeWidth={2} />
              </span>
              <span className="cx-edit-row__name">{presentation.name}</span>
              <span className="cx-edit-row__controls">
                <button
                  type="button"
                  className="cx-edit-button"
                  onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactHidden: false }))}
                  aria-label={t('compact.edit.show', { name: presentation.name })}
                >
                  <Eye size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RoomGroup({ group, props, tileActions }: { group: HomeGroup; props: CompactHomeProps; tileActions: TileActions }) {
  const { t } = useI18n();
  const meta = [
    ...group.readings,
    group.unavailableCount === 1
      ? t('compact.home.unavailableOne')
      : group.unavailableCount > 1
        ? t('compact.home.unavailableMany', { count: group.unavailableCount })
        : null,
  ].filter(Boolean).join(' · ');
  const headingId = `cx-group-${group.id}`;

  return (
    <section className="cx-home-group" aria-labelledby={headingId}>
      <SectionHeader
        id={headingId}
        title={group.title}
        meta={meta || undefined}
        action={
          !props.editing.isEditing && group.areaId ? (
            <LinkButton onClick={() => props.onOpenRoom(group.areaId)} ariaLabel={t('compact.home.openRoom', { name: group.title })}>
              {props.isPhone ? null : t('compact.home.open')}
              <ChevronRight size={14} aria-hidden="true" />
            </LinkButton>
          ) : undefined
        }
      />
      {props.editing.isEditing ? (
        <ul className="cx-edit-list">
          {group.tiles.map((tile, index) => (
            <EditRow key={tile.widget.id} tile={tile} index={index} count={group.tiles.length} siblings={group.tiles} editing={props.editing} />
          ))}
        </ul>
      ) : group.tiles.length > 0 ? (
        <TileGrid label={group.title}>
          {group.tiles.map((tile) => (
            <TileFor key={tile.widget.id} tile={tile} props={tileActions} />
          ))}
        </TileGrid>
      ) : null}
    </section>
  );
}

// The compact Home: a status line, what is pinned, what is on, then every room
// as a header and a grid of tiles. Drawn from the saved layout the generator
// writes, so it keeps the same persistence, commands and detail views.
export function CompactHome(props: CompactHomeProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const { sections, widgets, states, areas, editing, hiddenEntityIds, connection = 'connected' } = props;

  // Home Assistant sends every change in the house; Home is built again only
  // when one of the entities it shows changed, and then every tile but the
  // changed ones comes back from the cache as the same object.
  const homeStatesRef = useRef<MockEntityStateMap | undefined>(undefined);
  const homeStates = useMemo(() => {
    const selected = selectHomeStates(states, widgets, areas, homeStatesRef.current);
    homeStatesRef.current = selected;
    return selected;
  }, [areas, states, widgets]);
  const tileCache = useMemo(() => createHomeTileCache(), [formatNumber, t]);

  const view = useMemo(
    () =>
      buildHomeView({
        sections,
        widgets,
        states: homeStates,
        areas,
        t,
        format: formatNumber,
        hiddenEntityIds,
        connection,
        cache: tileCache,
      }),
    [areas, connection, formatNumber, hiddenEntityIds, homeStates, sections, t, tileCache, widgets],
  );

  // The board's handlers are new functions on each of its renders; the tiles
  // get stable ones that call the latest, so their memo holds.
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;
  const tileActions = useMemo<TileActions>(
    () => ({
      connection,
      onToggleTile: (widget) => latestPropsRef.current.onToggleTile(widget),
      onOpenTile: (widget) => latestPropsRef.current.onOpenTile(widget),
      onClimateStep: (widget, next) => latestPropsRef.current.onClimateStep(widget, next),
    }),
    [connection],
  );

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isPeopleOpen, setIsPeopleOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const searchButtonRef = useRef<HTMLButtonElement | null>(null);

  // The search sheet gives focus back to whatever had it, and so does a device
  // opened from it. After Ctrl+K from nowhere in particular, that is the
  // search button, not the top of the document.
  const openSearch = () => {
    const active = document.activeElement;
    if (!active || active === document.body) searchButtonRef.current?.focus({ preventScroll: true });
    setIsSearchOpen(true);
  };
  const openSearchRef = useRef(openSearch);
  openSearchRef.current = openSearch;

  // Ctrl+K (Cmd+K on a Mac) opens the search from anywhere on Home.
  const isEditingLayout = editing.isEditing;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldOpenSearchFromShortcut(event, { isEditing: isEditingLayout, home: pageRef.current })) return;
      event.preventDefault();
      openSearchRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditingLayout]);

  const weather = view.weatherEntityId ? homeStates[view.weatherEntityId] : undefined;
  const weatherKey = weatherConditionKey(weather?.state);
  // In the unit the weather card is set to, like the weather detail.
  const weatherTemperature = typeof weather?.rawAttributes?.temperature === 'number'
    ? toDisplayTemperature(weather.rawAttributes.temperature, weatherTemperatureUnit(weather), view.weatherUnit)
    : undefined;
  const WeatherIcon = weatherConditionIcon(weather?.state, homeStates['sun.sun']?.state === 'below_horizon');
  const attention = props.attentionItems;
  const today = formatDate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' });

  const roomTitleByWidgetId = useMemo(
    () => new Map(view.groups.flatMap((group) => group.tiles.map((tile) => [tile.widget.id, group.title] as const))),
    [view.groups],
  );
  const labelFor = (tile: HomeTile) => roomTitleByWidgetId.get(tile.widget.id);

  return (
    <div className="cx-page" data-testid="compact-home" ref={pageRef}>
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('compact.home.title')}</h1>
          <span className="cx-page__subtitle">
            {props.isPhone && props.placeLabel ? props.placeLabel : today.charAt(0).toUpperCase() + today.slice(1)}
          </span>
        </div>
        {props.isPhone ? (
          <div className="cx-page__actions">
            {props.onOpenBaby ? (
              <button type="button" className="cx-header-button cx-header-button--baby" onClick={props.onOpenBaby} aria-label={t('compact.nav.babyLive')}>
                <Video size={18} aria-hidden="true" />
                <span className="cx-header-button__text">{t('babyMonitor.title')}</span>
              </button>
            ) : null}
            <button
              ref={searchButtonRef}
              type="button"
              className="cx-header-button"
              data-icon-only
              onClick={openSearch}
              aria-label={t('compact.search.open')}
              aria-haspopup="dialog"
            >
              <Search size={18} aria-hidden="true" />
            </button>
            <ActivityBellButton count={props.activityBadge} onOpen={props.onOpenActivity} />
            <button type="button" className="cx-header-button" data-icon-only onClick={props.user.onOpen} aria-label={t('navigation.profile.open')} style={{ borderRadius: 999 }}>
              <CompactAvatar name={props.user.name} avatarUrl={props.user.avatarUrl} />
            </button>
          </div>
        ) : (
          <>
            <button ref={searchButtonRef} type="button" className="cx-search-button" onClick={openSearch} aria-keyshortcuts="Control+K" aria-haspopup="dialog">
              <Search size={16} aria-hidden="true" />
              <span className="cx-search-button__text">{t('compact.search.open')}</span>
              <kbd>Ctrl K</kbd>
            </button>
            {editing.canEdit && !editing.isEditing ? (
              <button type="button" className="cx-header-button" onClick={editing.onEnter}>
                <PencilLine size={15} aria-hidden="true" />
                {t('compact.edit.enter')}
              </button>
            ) : null}
          </>
        )}
      </header>

      {editing.isEditing ? (
        <div className="cx-edit-bar" role="toolbar" aria-label={t('compact.edit.toolbar')}>
          <span className="cx-edit-bar__status">{editing.statusLabel ?? t('compact.edit.hint')}</span>
          {editing.onConfigureWeather ? (
            <button type="button" className="cx-header-button" onClick={editing.onConfigureWeather}>
              <CloudSun size={15} aria-hidden="true" />
              {t('cardSettings.weather.open')}
            </button>
          ) : null}
          {editing.onRegenerate ? (
            <button type="button" className="cx-header-button" onClick={editing.onRegenerate} disabled={editing.isBusy}>
              <RefreshCw size={15} aria-hidden="true" />
              {t('compact.edit.regenerate')}
            </button>
          ) : null}
          {editing.hasUnsavedChanges ? (
            <button type="button" className="cx-header-button" onClick={editing.onDiscard} disabled={editing.isBusy}>
              {t('compact.edit.discard')}
            </button>
          ) : null}
          <button type="button" className="cx-primary-button" onClick={editing.onDone} disabled={editing.isBusy}>
            {editing.isBusy ? t('compact.edit.saving') : t('compact.edit.done')}
          </button>
        </div>
      ) : (
        <div className="cx-chip-row">
          {weather ? (
            <StatusChip
              icon={WeatherIcon}
              value={weatherTemperature !== undefined ? `${formatNumber(weatherTemperature, { maximumFractionDigits: 0 })}°` : '–'}
              label={weatherKey ? t('compact.home.outsideCondition', { condition: t(weatherKey) }) : t('compact.home.outside')}
              onClick={props.onOpenWeather}
            />
          ) : null}
          {view.indoor ? (
            <StatusChip
              icon={Thermometer}
              value={[view.indoor.temperature, view.indoor.humidity].filter(Boolean).join(' · ')}
              label={t('compact.home.inside')}
            />
          ) : null}
          {view.people ? (
            <StatusChip
              icon={Users}
              value={t('compact.home.peopleValue', { home: view.people.home, total: view.people.total })}
              label={t('compact.home.peopleLabel')}
              onClick={() => setIsPeopleOpen(true)}
            />
          ) : null}
          {attention.length > 0 ? (
            <StatusChip
              icon={AlertTriangle}
              tone="warning"
              value={attention.length > 1 ? `${attention[0].title} · +${attention.length - 1}` : attention[0].title}
              onClick={props.onOpenActivity}
            />
          ) : null}
        </div>
      )}

      {!editing.isEditing && view.pinned.length > 0 ? (
        <section className="cx-home-group" aria-labelledby="cx-home-pinned">
          <SectionHeader id="cx-home-pinned" title={t('compact.home.pinned')} />
          <TileGrid label={t('compact.home.pinned')}>
            {view.pinned.map((tile) => <TileFor key={`pinned-${tile.widget.id}`} tile={tile} props={tileActions} context={labelFor(tile)} />)}
          </TileGrid>
        </section>
      ) : null}

      {!editing.isEditing && view.onNow.length > 0 ? (
        <section className="cx-home-group" aria-labelledby="cx-home-on-now">
          <SectionHeader id="cx-home-on-now" title={t('compact.home.onNow')} meta={String(view.onNow.length)} />
          <TileGrid label={t('compact.home.onNow')}>
            {view.onNow.map((tile) => <TileFor key={`on-${tile.widget.id}`} tile={tile} narrow props={tileActions} context={labelFor(tile)} />)}
          </TileGrid>
        </section>
      ) : null}

      {view.groups.length === 0 ? (
        <p className="cx-home-empty">{t('compact.home.empty')}</p>
      ) : (
        <div className="cx-home-rooms">
          {view.groups.map((group) => <RoomGroup key={group.id} group={group} props={props} tileActions={tileActions} />)}
          {editing.isEditing && view.hidden.length > 0 ? (
            <HiddenGroup tiles={view.hidden} editing={editing} />
          ) : null}
        </div>
      )}

      <PeopleSheet open={isPeopleOpen} onClose={() => setIsPeopleOpen(false)} states={states} />

      <HomeSearch
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        groups={view.groups}
        onOpenDevice={props.onOpenTile}
        onOpenRoom={props.onOpenRoom}
      />
    </div>
  );
}

export default CompactHome;
