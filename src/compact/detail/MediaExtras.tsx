import { Repeat, Repeat1, Shuffle, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityState } from '../../types/ha';
import { numberAttribute, stringAttribute, stringList } from './DetailParts';
import { SelectField } from './DeviceParts';
import './detailExtras.css';

// Mute, shuffle, repeat and the sound mode of a player. Each command is
// optional: a caller without it shows nothing for it.
export type MediaExtraCommands = {
  onMute?: () => void;
  onShuffle?: () => void;
  // Steps through off, all and one, as Home Assistant's players do.
  onRepeat?: () => void;
  onSoundMode?: (mode: string) => void;
};

// Home Assistant's MediaPlayerEntityFeature bits.
const MEDIA_VOLUME_MUTE = 8;
const MEDIA_SHUFFLE_SET = 32768;
const MEDIA_SELECT_SOUND_MODE = 65536;
const MEDIA_REPEAT_SET = 262144;

const REPEAT_LABELS = {
  off: 'detailExtras.repeatOff',
  all: 'detailExtras.repeatAll',
  one: 'detailExtras.repeatOne',
} as const;

function readBoolean(entity: MockEntityState, key: string): boolean | undefined {
  const raw = entity.rawAttributes?.[key];
  return typeof raw === 'boolean' ? raw : undefined;
}

export function MediaExtras({ entity, commands }: { entity: MockEntityState; commands: MediaExtraCommands }) {
  const { t } = useI18n();
  const attributes = entity.rawAttributes;
  const features = entity.supportedFeatures ?? numberAttribute(attributes, 'supported_features') ?? 0;
  const muted = typeof entity.mediaMuted === 'boolean' ? entity.mediaMuted : readBoolean(entity, 'is_volume_muted');
  const shuffle = readBoolean(entity, 'shuffle');
  const repeatRaw = stringAttribute(attributes, 'repeat');
  const repeat = repeatRaw === 'all' || repeatRaw === 'one' || repeatRaw === 'off' ? repeatRaw : undefined;
  const soundModes = stringList(attributes?.sound_mode_list);
  const soundMode = stringAttribute(attributes, 'sound_mode');

  const canMute = Boolean(commands.onMute) && ((features & MEDIA_VOLUME_MUTE) !== 0 || muted !== undefined);
  const canShuffle = Boolean(commands.onShuffle) && ((features & MEDIA_SHUFFLE_SET) !== 0 || shuffle !== undefined);
  const canRepeat = Boolean(commands.onRepeat) && ((features & MEDIA_REPEAT_SET) !== 0 || repeat !== undefined);
  const canSoundMode = Boolean(commands.onSoundMode) && soundModes.length > 1 &&
    ((features & MEDIA_SELECT_SOUND_MODE) !== 0 || soundMode !== undefined);

  if (!canMute && !canShuffle && !canRepeat && !canSoundMode) return null;
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  return (
    <>
      {canMute || canShuffle || canRepeat ? (
        <div className="cx-button-row cx-extras-button-row">
          {canMute ? (
            <button type="button" className="cx-secondary-button cx-extras-toggle" aria-pressed={Boolean(muted)} onClick={commands.onMute}>
              {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              {muted ? t('detailExtras.unmute') : t('detailExtras.mute')}
            </button>
          ) : null}
          {canShuffle ? (
            <button type="button" className="cx-secondary-button cx-extras-toggle" aria-pressed={Boolean(shuffle)} onClick={commands.onShuffle}>
              <Shuffle size={16} aria-hidden="true" />
              {t('detailExtras.shuffle')}
            </button>
          ) : null}
          {canRepeat ? (
            <button
              type="button"
              className="cx-secondary-button cx-extras-toggle"
              aria-pressed={repeat !== undefined && repeat !== 'off'}
              onClick={commands.onRepeat}
            >
              <RepeatIcon size={16} aria-hidden="true" />
              {repeat && repeat !== 'off' ? `${t('detailExtras.repeat')} · ${t(REPEAT_LABELS[repeat])}` : t('detailExtras.repeat')}
            </button>
          ) : null}
        </div>
      ) : null}

      {canSoundMode && commands.onSoundMode ? (
        <ul className="cx-detail-list">
          <li className="cx-detail-list__row">
            <span className="cx-detail-list__label">{t('detailExtras.soundMode')}</span>
            <SelectField
              label={t('detailExtras.soundMode')}
              value={soundMode ?? ''}
              options={soundModes.map((mode) => ({ value: mode, label: mode }))}
              onChange={(mode) => {
                if (mode) commands.onSoundMode?.(mode);
              }}
            />
          </li>
        </ul>
      ) : null}
    </>
  );
}
