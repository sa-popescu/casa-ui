import { ArrowDown, ArrowUp, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MediaGroupAction, MediaGroupingOptions } from '../../pages/media/surface/mediaGroupingOptions';
import type { HaEntityState } from '../../types/ha';
import { ChoiceRow, DetailSection, PowerButton, RangeField, numberAttribute, stringAttribute, stringList } from './DetailParts';
import { MediaGroupSection } from './MediaGroupSection';
import { MediaExtras, type MediaExtraCommands } from './MediaExtras';

export type CoverCommands = {
  onOpen: () => void;
  onStop: () => void;
  onClose: () => void;
  onPosition: (position: number) => void;
  // Slats of a venetian blind, when the cover has them.
  onTilt?: (position: number) => void;
  onTiltOpen?: () => void;
  onTiltClose?: () => void;
  onTiltStop?: () => void;
};

// Home Assistant's cover feature bits.
const COVER_SET_POSITION = 4;
const COVER_OPEN_TILT = 16;
const COVER_CLOSE_TILT = 32;
const COVER_STOP_TILT = 64;
const COVER_SET_TILT_POSITION = 128;

export function CoverDetail({ entity, commands }: { entity: HaEntityState; commands: CoverCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const position = numberAttribute(attributes, 'current_position');
  const features = entity.supportedFeatures ?? numberAttribute(attributes, 'supported_features') ?? 0;
  const canSetPosition = (features & COVER_SET_POSITION) !== 0 && position !== undefined;
  const tilt = numberAttribute(attributes, 'current_tilt_position');
  const canSetTilt = (features & COVER_SET_TILT_POSITION) !== 0 && tilt !== undefined && Boolean(commands.onTilt);
  const canMoveTilt = !canSetTilt && (features & (COVER_OPEN_TILT | COVER_CLOSE_TILT)) !== 0 && Boolean(commands.onTiltOpen);

  return (
    <>
      <div className="cx-button-row">
        <button type="button" className="cx-secondary-button" onClick={commands.onOpen} disabled={entity.state === 'open' && position === 100}>
          <ArrowUp size={16} aria-hidden="true" />
          {t('compact.detail.coverOpen')}
        </button>
        <button type="button" className="cx-secondary-button" onClick={commands.onStop}>
          <Square size={14} aria-hidden="true" />
          {t('compact.detail.coverStop')}
        </button>
        <button type="button" className="cx-secondary-button" onClick={commands.onClose} disabled={entity.state === 'closed'}>
          <ArrowDown size={16} aria-hidden="true" />
          {t('compact.detail.coverClose')}
        </button>
      </div>
      {canSetPosition ? (
        <RangeField
          label={t('compact.detail.position')}
          value={position}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onPosition}
        />
      ) : null}
      {canSetTilt && tilt !== undefined && commands.onTilt ? (
        <RangeField
          label={t('detailDevices.detail.tilt')}
          value={tilt}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          ends={[t('detailDevices.detail.tiltClosed'), t('detailDevices.detail.tiltOpen')]}
          onCommit={commands.onTilt}
        />
      ) : null}
      {canMoveTilt ? (
        <DetailSection title={t('detailDevices.detail.tilt')}>
          <div className="cx-button-row">
            {(features & COVER_OPEN_TILT) !== 0 ? (
              <button type="button" className="cx-secondary-button" onClick={commands.onTiltOpen}>
                <ArrowUp size={16} aria-hidden="true" />
                {t('compact.detail.coverOpen')}
              </button>
            ) : null}
            {(features & COVER_STOP_TILT) !== 0 && commands.onTiltStop ? (
              <button type="button" className="cx-secondary-button" onClick={commands.onTiltStop}>
                <Square size={14} aria-hidden="true" />
                {t('compact.detail.coverStop')}
              </button>
            ) : null}
            {(features & COVER_CLOSE_TILT) !== 0 && commands.onTiltClose ? (
              <button type="button" className="cx-secondary-button" onClick={commands.onTiltClose}>
                <ArrowDown size={16} aria-hidden="true" />
                {t('compact.detail.coverClose')}
              </button>
            ) : null}
          </div>
        </DetailSection>
      ) : null}
    </>
  );
}

export type MediaCommands = {
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onVolume: (percent: number) => void;
  onPower: () => void;
  onSource: (source: string) => void;
  // Speaker groups; without it the detail offers none.
  onGroup?: (action: MediaGroupAction) => Promise<boolean> | void;
} & MediaExtraCommands;

export function MediaDetail({
  entity,
  commands,
  grouping,
}: {
  entity: HaEntityState;
  commands: MediaCommands;
  grouping?: MediaGroupingOptions | null;
}) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const isOff = entity.state === 'off' || entity.state === 'standby';
  const isPlaying = entity.state === 'playing';
  const title = entity.mediaTitle || stringAttribute(attributes, 'media_title');
  const artist = entity.mediaArtist || stringAttribute(attributes, 'media_artist') || entity.mediaChannel;
  const artwork = entity.mediaImageUrl || entity.imageUrl || stringAttribute(attributes, 'entity_picture');
  const volume = numberAttribute(attributes, 'volume_level');
  const sources = stringList(attributes?.source_list);

  return (
    <>
      <div className="cx-media-now">
        {artwork ? <img className="cx-media-now__art" src={artwork} alt="" /> : <span className="cx-media-now__art" aria-hidden="true" />}
        <span className="cx-media-now__text">
          <span className="cx-media-now__title">{title || t('compact.detail.nothingPlaying')}</span>
          {artist ? <span className="cx-media-now__artist">{artist}</span> : null}
        </span>
      </div>

      {isOff ? (
        <PowerButton isOn={false} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />
      ) : (
        <div className="cx-button-row">
          <button type="button" className="cx-secondary-button" onClick={commands.onPrevious} aria-label={t('compact.detail.previous')}>
            <SkipBack size={18} aria-hidden="true" />
          </button>
          <button type="button" className="cx-power-button" onClick={commands.onPlayPause}>
            {isPlaying ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            {isPlaying ? t('compact.detail.pause') : t('compact.detail.play')}
          </button>
          <button type="button" className="cx-secondary-button" onClick={commands.onNext} aria-label={t('compact.detail.next')}>
            <SkipForward size={18} aria-hidden="true" />
          </button>
        </div>
      )}

      {!isOff && volume !== undefined ? (
        <RangeField
          label={t('compact.detail.volume')}
          value={Math.round(volume * 100)}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onVolume}
        />
      ) : null}

      {!isOff ? <MediaExtras entity={entity} commands={commands} /> : null}

      {!isOff && sources.length > 1 ? (
        <DetailSection title={t('compact.detail.source')}>
          <ChoiceRow
            label={t('compact.detail.source')}
            options={sources.map((source) => ({ value: source, label: source }))}
            value={stringAttribute(attributes, 'source')}
            onChange={commands.onSource}
          />
        </DetailSection>
      ) : null}

      {!isOff && grouping && commands.onGroup ? <MediaGroupSection grouping={grouping} onGroup={commands.onGroup} /> : null}

      {!isOff ? (
        <PowerButton isOn onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />
      ) : null}
    </>
  );
}
