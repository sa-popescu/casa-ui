import { useMemo } from 'react';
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
        <button type="button" className="cx-secondary-button cx-detail-more" onClick={onShowAllControls}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t('compact.detail.allControls')}
        </button>
      </div>
    </DetailSheet>
  );
}
