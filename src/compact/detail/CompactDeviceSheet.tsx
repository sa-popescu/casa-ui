import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { describeTile } from '../home/tileModel';
import { ClimateDetail, type ClimateCommands } from './ClimateDetail';
import { CoverDetail, MediaDetail, type CoverCommands, type MediaCommands } from './CoverMediaDetail';
import { DetailSection, PowerButton, ReadingList, ToggleList } from './DetailParts';
import { FanDetail, type FanCommands } from './FanDetail';
import { LightDetail, type LightCommands } from './LightDetail';
import { findRelatedEntities } from './relatedEntities';
import './detail.css';

// The device kinds with a compact detail. Everything else (cameras, locks, the
// alarm, the vacuum, sensors) keeps its full panel.
const COMPACT_KINDS = new Set<Widget['kind']>(['climate', 'light', 'switch', 'fan', 'cover', 'media']);

export function hasCompactDetail(widget: Widget | null | undefined): widget is Widget {
  return Boolean(widget && COMPACT_KINDS.has(widget.kind));
}

const COMPACT_KIND_BY_DOMAIN: Record<string, Widget['kind']> = {
  media_player: 'media',
  light: 'light',
  switch: 'switch',
  input_boolean: 'switch',
  fan: 'fan',
  climate: 'climate',
  cover: 'cover',
};

// The compact detail kind for an entity that has no card on Home (a player
// with no room, say), or undefined when it has none.
export function compactKindForEntity(entityId: string): Widget['kind'] | undefined {
  return COMPACT_KIND_BY_DOMAIN[entityId.split('.')[0]];
}

export type DetailRoomOption = { id: string; name: string };

export type DetailRoomControl = {
  areaId: string | null;
  options: DetailRoomOption[];
  // Resolves false when Home Assistant refused the change.
  onChange: (areaId: string | null) => Promise<boolean>;
};

export type CompactDeviceCommands = {
  climate: ClimateCommands;
  light: LightCommands;
  fan: FanCommands;
  cover: CoverCommands;
  media: MediaCommands;
  toggleSwitch: () => void;
  toggleRelated: (entityId: string, next: boolean) => void;
};

type CompactDeviceSheetProps = {
  widget: Widget;
  roomName?: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  commands: CompactDeviceCommands;
  onClose: () => void;
  onShowAllControls: () => void;
  // Present for administrators: moves the device to another room.
  room?: DetailRoomControl;
};

// A device's detail as the redesign draws it: the controls people use every
// day, the device's own extra switches and readings, and a way to the full
// panel for everything else.
export function CompactDeviceSheet({
  widget,
  roomName,
  states,
  entityRegistry,
  deviceRegistry,
  commands,
  onClose,
  onShowAllControls,
  room,
}: CompactDeviceSheetProps) {
  const { t, formatNumber } = useI18n();
  const entity = states[widget.entityId];
  const presentation = describeTile(widget, entity, t, (value, options) => formatNumber(value, options));
  const related = useMemo(
    () =>
      findRelatedEntities({
        entityId: widget.entityId,
        entityRegistry,
        deviceRegistry,
        states,
        format: (value, options) => formatNumber(value, options),
      }),
    [deviceRegistry, entityRegistry, formatNumber, states, widget.entityId],
  );
  const subtitle = roomName ? `${roomName} · ${presentation.status}` : presentation.status;

  const panel = (() => {
    if (!entity || presentation.unavailable) return null;
    switch (widget.kind) {
      case 'climate':
        return <ClimateDetail entity={entity} commands={commands.climate} />;
      case 'light':
        return <LightDetail entity={entity} commands={commands.light} />;
      case 'fan':
        return <FanDetail entity={entity} commands={commands.fan} />;
      case 'cover':
        return <CoverDetail entity={entity} commands={commands.cover} />;
      case 'media':
        return <MediaDetail entity={entity} commands={commands.media} />;
      case 'switch':
        return (
          <PowerButton
            isOn={presentation.isOn}
            onLabel={t('compact.detail.turnOn')}
            offLabel={t('compact.detail.turnOff')}
            onClick={commands.toggleSwitch}
          />
        );
      default:
        return null;
    }
  })();

  return (
    <DetailSheet
      open
      onClose={onClose}
      title={presentation.name}
      subtitle={subtitle}
      icon={presentation.icon}
      tone={presentation.tone}
      closeLabel={t('builder.closeDevice')}
    >
      <div className="cx-detail" data-testid="compact-device-detail">
        {panel}
        {related.toggles.length > 0 ? (
          <DetailSection title={t('compact.detail.options')}>
            <ToggleList items={related.toggles} onToggle={commands.toggleRelated} />
          </DetailSection>
        ) : null}
        {related.readings.length > 0 ? (
          <DetailSection title={t('compact.detail.readings')}>
            <ReadingList items={related.readings} />
          </DetailSection>
        ) : null}
        {room ? <RoomPicker room={room} /> : null}
        <button type="button" className="cx-secondary-button cx-detail-more" onClick={onShowAllControls}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t('compact.detail.allControls')}
        </button>
      </div>
    </DetailSheet>
  );
}

// Which room the device is in, changeable in place. Home Assistant is the
// authority: the choice shows as saved only once it accepted it.
function RoomPicker({ room }: { room: DetailRoomControl }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const value = pending !== undefined ? pending : room.areaId;

  const choose = async (next: string | null) => {
    setPending(next);
    setFailed(false);
    const saved = await room.onChange(next);
    setPending(undefined);
    setFailed(!saved);
  };

  return (
    <DetailSection title={t('compact.detail.room')}>
      <div className="cx-room-row">
        <select
          className="cx-room-select"
          value={value ?? ''}
          disabled={pending !== undefined}
          aria-label={t('compact.detail.room')}
          onChange={(event) => void choose(event.target.value || null)}
        >
          <option value="">{t('compact.detail.noRoom')}</option>
          {room.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </div>
      {failed ? <p className="cx-room-note cx-room-note--error">{t('compact.detail.roomFailed')}</p> : null}
    </DetailSection>
  );
}
