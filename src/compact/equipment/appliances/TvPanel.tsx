import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Minus, Plus, Volume2, VolumeX } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { RangeField } from '../../detail/DetailParts';
import { ActionButton, isOff, listAttr, numberAttr, stringAttr } from './applianceControls';
import type { PanelProps } from './AppliancePanels';
import type { Appliance, ApplianceEntity } from './applianceModel';

/**
 * The TV: its sound, what it shows (an app or an input), a remote, and the
 * two cures for a TV that hangs. The player is the one the household uses
 * (a universal player over the TV's integrations, when there is one); the
 * remote is the TV's own remote entity.
 */

type RemoteKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'home' | 'options' | 'channelUp' | 'channelDown' | 'play' | 'pause' | 'mute';

// The command names each integration's remote.send_command takes.
const BRAVIA_KEYS: Record<RemoteKey, string> = {
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  ok: 'Confirm',
  back: 'Return',
  home: 'Home',
  options: 'Options',
  channelUp: 'ChannelUp',
  channelDown: 'ChannelDown',
  play: 'Play',
  pause: 'Pause',
  mute: 'Mute',
};

const ANDROID_KEYS: Record<RemoteKey, string> = {
  up: 'DPAD_UP',
  down: 'DPAD_DOWN',
  left: 'DPAD_LEFT',
  right: 'DPAD_RIGHT',
  ok: 'DPAD_CENTER',
  back: 'BACK',
  home: 'HOME',
  options: 'MENU',
  channelUp: 'CHANNEL_UP',
  channelDown: 'CHANNEL_DOWN',
  play: 'MEDIA_PLAY',
  pause: 'MEDIA_PAUSE',
  mute: 'MUTE',
};

const KEYBOARD: Record<string, RemoteKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'ok',
  Backspace: 'back',
};

function tvSlots(appliance: Appliance) {
  const visible = (entity: ApplianceEntity) => !entity.hidden;
  const buttons = appliance.entities.filter((entity) => entity.domain === 'button' && visible(entity));
  return {
    remote: appliance.entities.find((entity) => entity.domain === 'remote' && visible(entity)),
    restart: buttons.find((entity) => entity.deviceClass === 'restart' || /restart|reboot/i.test(`${entity.originalName} ${entity.entityId}`)),
    terminate: buttons.find((entity) => /terminate|close.?apps|opre[sș]te.?aplica/i.test(`${entity.originalName} ${entity.entityId}`)),
  };
}

export function tvEntityIds(appliance: Appliance) {
  const slots = tvSlots(appliance);
  return new Set([
    appliance.primaryEntityId ?? '',
    slots.remote?.entityId ?? '',
    slots.restart?.entityId ?? '',
    slots.terminate?.entityId ?? '',
    // The TV's own players behind the household's one.
    ...appliance.entities.filter((entity) => entity.domain === 'media_player').map((entity) => entity.entityId),
  ]);
}

export function TvPanel({ appliance, states, run, onOpenChannels }: PanelProps & { onOpenChannels?: () => void }) {
  const { t } = useI18n();
  const playerId = appliance.primaryEntityId?.startsWith('media_player.') ? appliance.primaryEntityId : null;
  const player = playerId ? states[playerId] : undefined;
  const slots = tvSlots(appliance);
  const remoteState = slots.remote ? states[slots.remote.entityId] : undefined;
  const on = player ? !isOff(player.state) : remoteState ? remoteState.state === 'on' : false;
  const keys = slots.remote && /android/i.test(slots.remote.platform ?? '') ? ANDROID_KEYS : BRAVIA_KEYS;
  const volume = numberAttr(player, 'volume_level');
  const muted = player?.rawAttributes?.is_volume_muted === true;
  const sources = listAttr(player, 'source_list');
  const source = stringAttr(player, 'source');
  const press = (key: RemoteKey) => {
    if (!slots.remote) return;
    void run('remote', 'send_command', { entity_id: slots.remote.entityId, command: keys[key] });
  };
  const remoteReady = Boolean(slots.remote) && on;
  const onRemoteKey = (event: KeyboardEvent<HTMLElement>) => {
    const key = KEYBOARD[event.key];
    if (!key || !remoteReady || event.target !== event.currentTarget) return;
    event.preventDefault();
    press(key);
  };

  return (
    <div className="cx-eq-columns">
      <div className="cx-eq-column">
        {playerId && volume !== undefined ? (
          <section className="cx-eq-panel">
            <h2 className="cx-eq-panel__title">{t('equipment.tv.volume')}</h2>
            <div className="cx-eq-number cx-eq-volume">
              <button type="button" aria-label={t('equipment.tv.quieter')} disabled={!on} onClick={() => void run('media_player', 'volume_down', { entity_id: playerId })}>
                <Minus size={16} aria-hidden="true" />
              </button>
              <span className="cx-eq-grow">
                <RangeField
                  label={t('equipment.tv.volume')}
                  ariaLabel={t('equipment.tv.volume')}
                  value={Math.round(volume * 100)}
                  min={0}
                  max={100}
                  step={1}
                  disabled={!on}
                  format={(value) => String(Math.round(value))}
                  onCommit={(value) => void run('media_player', 'volume_set', { entity_id: playerId, volume_level: value / 100 })}
                />
              </span>
              <button type="button" aria-label={t('equipment.tv.louder')} disabled={!on} onClick={() => void run('media_player', 'volume_up', { entity_id: playerId })}>
                <Plus size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-pressed={muted}
                aria-label={t(muted ? 'devices.unmute' : 'devices.mute')}
                disabled={!on}
                onClick={() => void run('media_player', 'volume_mute', { entity_id: playerId, is_volume_muted: !muted })}
              >
                {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              </button>
            </div>
          </section>
        ) : null}

        {playerId && sources.length > 0 ? (
          <section className="cx-eq-panel">
            <h2 className="cx-eq-panel__title">
              {t('equipment.tv.sources')}
              {on && source ? <small>{t('equipment.now', { value: source })}</small> : null}
            </h2>
            <div className="cx-eq-sources" role="group" aria-label={t('equipment.tv.sources')}>
              {sources.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="cx-option"
                  aria-pressed={on && item === source}
                  onClick={() => void run('media_player', 'select_source', { entity_id: playerId, source: item })}
                >
                  {item}
                </button>
              ))}
            </div>
            {!on ? <span className="cx-eq-muted">{t('equipment.tv.sourceTurnsOn')}</span> : null}
          </section>
        ) : null}

        {slots.restart || slots.terminate ? (
          <section className="cx-eq-panel">
            <h2 className="cx-eq-panel__title">{t('equipment.tv.stuck')}</h2>
            <div className="cx-eq-buttons">
              {slots.terminate ? (
                <ActionButton
                  label={t('equipment.tv.closeApps')}
                  disabled={!on}
                  onRun={() => void run('button', 'press', { entity_id: slots.terminate!.entityId })}
                />
              ) : null}
              {slots.restart ? (
                <ActionButton
                  label={t('equipment.tv.restart')}
                  confirmText={t('equipment.tv.restartConfirm')}
                  disabled={!on}
                  onRun={() => void run('button', 'press', { entity_id: slots.restart!.entityId })}
                />
              ) : null}
            </div>
            <span className="cx-eq-muted">{t('equipment.tv.stuckHint')}</span>
          </section>
        ) : null}

        {onOpenChannels ? (
          <button type="button" className="ui-button cx-eq-start" onClick={onOpenChannels}>
            {t('equipment.tv.channels')}
          </button>
        ) : null}
      </div>

      {slots.remote ? (
        <section
          className="cx-eq-panel cx-eq-remote"
          aria-label={t('equipment.tv.remote')}
          tabIndex={0}
          onKeyDown={onRemoteKey}
        >
          <h2 className="cx-eq-panel__title cx-eq-start">{t('equipment.tv.remote')}</h2>
          <div className="cx-eq-remote__ring">
            <button type="button" data-key="up" aria-label={t('equipment.tv.up')} disabled={!remoteReady} onClick={() => press('up')}>
              <ChevronUp size={26} aria-hidden="true" />
            </button>
            <button type="button" data-key="left" aria-label={t('equipment.tv.left')} disabled={!remoteReady} onClick={() => press('left')}>
              <ChevronLeft size={26} aria-hidden="true" />
            </button>
            <button type="button" data-key="ok" disabled={!remoteReady} onClick={() => press('ok')}>
              {t('equipment.tv.ok')}
            </button>
            <button type="button" data-key="right" aria-label={t('equipment.tv.right')} disabled={!remoteReady} onClick={() => press('right')}>
              <ChevronRight size={26} aria-hidden="true" />
            </button>
            <button type="button" data-key="down" aria-label={t('equipment.tv.down')} disabled={!remoteReady} onClick={() => press('down')}>
              <ChevronDown size={26} aria-hidden="true" />
            </button>
          </div>
          {(
            [
              ['cx-eq-remote__keys', [['back', 'equipment.tv.back'], ['home', 'equipment.tv.home'], ['options', 'equipment.tv.options']]],
              [
                'cx-eq-remote__keys cx-eq-remote__keys--four',
                [['channelDown', 'equipment.tv.channelDown'], ['play', 'equipment.tv.play'], ['pause', 'equipment.tv.pause'], ['channelUp', 'equipment.tv.channelUp']],
              ],
            ] as const
          ).map(([className, keysOfRow]) => (
            <div key={className} className={className}>
              {keysOfRow.map(([key, label]) => (
                <button key={key} type="button" className="ui-button" disabled={!remoteReady} onClick={() => press(key)}>
                  {t(label)}
                </button>
              ))}
            </div>
          ))}
          <span className="cx-eq-muted cx-eq-start">
            {remoteReady ? t('equipment.tv.keyboardHint') : t('equipment.tv.remoteOff')}
          </span>
        </section>
      ) : null}
    </div>
  );
}
