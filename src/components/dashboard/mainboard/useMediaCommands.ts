import type { Widget } from '../../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../../types/ha';
import type { HaEntityStore } from '../../../services/haEntityStore';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  MEDIA_COMMAND_TTL_MS,
  resolveMediaState,
  resolveMediaRepeatMode,
  type MediaRepeatMode,
} from './mainBoardMediaModel';
import { normalizeLower, toBoolean, toFiniteNumber, toTrimmedString } from './mainBoardValueUtils';

export type HaCoordinatedCommandArgs = {
  key: string;
  entityId: string;
  domain: string;
  service: string;
  payload?: Record<string, unknown>;
  timeoutMs: number;
  confirmation?: 'entity_state' | 'service_response';
  confirm?: (entity: MockEntityState | undefined) => boolean;
  errorMessage: string;
};

type RunHaCoordinatedCommand = (args: HaCoordinatedCommandArgs) => Promise<boolean>;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function almostEqual(value: number | undefined, expected: number | undefined, tolerance = 0.15) {
  return (
    Number.isFinite(value) &&
    Number.isFinite(expected) &&
    Math.abs((value as number) - (expected as number)) <= tolerance
  );
}

/**
 * The commands of a media player card, through the coordinator. Like the
 * Media page's commands below, each one is a no-op while Home Assistant is
 * unreachable or the card has no player: nothing is played on a stand-in.
 */
export function useMediaCommands({
  activeWidget,
  isHaConnected,
  store,
  runHaCoordinatedCommand,
}: {
  activeWidget: Widget | undefined;
  isHaConnected: boolean;
  // Read when a command runs: the states as the interface shows them.
  store: Pick<HaEntityStore, 'getEntity'>;
  runHaCoordinatedCommand: RunHaCoordinatedCommand;
}) {
  const { t } = useI18n();

  // The player a command is for (the given card, else the open one), and its
  // state, while Home Assistant is there.
  const resolveTarget = (widget?: Widget, openCardOnly = false) => {
    const targetWidget = !openCardOnly && widget?.kind === 'media'
      ? widget
      : activeWidget?.kind === 'media'
        ? activeWidget
        : undefined;
    const entityId = isHaConnected ? targetWidget?.entityId : undefined;
    const liveEntity = entityId ? store.getEntity(entityId) : undefined;
    return { targetWidget, entityId, liveEntity };
  };

  const toggleMediaPlayback = (widget?: Widget) => {
    const targetWidget = widget ?? activeWidget;
    if (targetWidget?.kind !== 'media') return;
    const entityId = isHaConnected ? targetWidget.entityId : undefined;
    if (!entityId) return;
    const liveEntity = store.getEntity(entityId);
    const mediaState = resolveMediaState(liveEntity?.state ?? liveEntity?.stateLabel ?? targetWidget.status);
    if (mediaState === 'off' || mediaState === 'standby') {
      runHaCoordinatedCommand({
        key: 'media-playback',
        entityId,
        domain: 'media_player',
        service: 'turn_on',
        timeoutMs: MEDIA_COMMAND_TTL_MS,
        confirm: (entity) => !['off', 'standby', 'unavailable', 'unknown'].includes(resolveMediaState(
          toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
        )),
        errorMessage: t('command.media.power'),
      });
      return;
    }
    const expectedState = mediaState === 'playing' ? 'paused' : 'playing';
    runHaCoordinatedCommand({
      key: 'media-playback',
      entityId,
      domain: 'media_player',
      service: 'media_play_pause',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => resolveMediaState(
        toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
      ) === expectedState,
      errorMessage: t('command.media.playback'),
    });
  };

  const toggleMediaPower = () => {
    const { targetWidget, entityId, liveEntity } = resolveTarget(undefined, true);
    if (!entityId) return;
    const mediaState = resolveMediaState(liveEntity?.state ?? liveEntity?.stateLabel ?? targetWidget?.status);
    const shouldTurnOn = ['idle', 'unavailable', 'unknown', 'off', 'standby'].includes(mediaState);
    const service = shouldTurnOn ? 'turn_on' : 'turn_off';
    runHaCoordinatedCommand({
      key: 'media-power',
      entityId,
      domain: 'media_player',
      service,
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => {
        const nextState = resolveMediaState(toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel));
        return shouldTurnOn
          ? !['off', 'standby', 'unavailable', 'unknown'].includes(nextState)
          : ['off', 'standby'].includes(nextState);
      },
      errorMessage: t('command.media.state'),
    });
  };

  const previousMediaTrack = (widget?: Widget) => {
    const { entityId } = resolveTarget(widget);
    if (!entityId) return;
    runHaCoordinatedCommand({
      key: 'media-previous',
      entityId,
      domain: 'media_player',
      service: 'media_previous_track',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirmation: 'service_response',
      errorMessage: t('command.media.previous'),
    });
  };

  const nextMediaTrack = (widget?: Widget) => {
    const { entityId } = resolveTarget(widget);
    if (!entityId) return;
    runHaCoordinatedCommand({
      key: 'media-next',
      entityId,
      domain: 'media_player',
      service: 'media_next_track',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirmation: 'service_response',
      errorMessage: t('command.media.next'),
    });
  };

  const setMediaVolume = (nextVolume: number) => {
    const { entityId } = resolveTarget(undefined, true);
    if (!entityId) return;
    const safeVolume = clamp(Math.round(nextVolume), 0, 100);
    runHaCoordinatedCommand({
      key: 'media-volume',
      entityId,
      domain: 'media_player',
      service: 'volume_set',
      payload: { volume_level: safeVolume / 100 },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => almostEqual(
        toFiniteNumber(entity?.volumeLevel),
        safeVolume,
        1,
      ),
      errorMessage: t('command.media.volume'),
    });
  };

  const toggleMediaMute = () => {
    const { entityId, liveEntity } = resolveTarget(undefined, true);
    if (!entityId) return;
    const currentMuted = typeof liveEntity?.mediaMuted === 'boolean' ? liveEntity.mediaMuted : false;
    const nextMuted = !currentMuted;
    runHaCoordinatedCommand({
      key: 'media-mute',
      entityId,
      domain: 'media_player',
      service: 'volume_mute',
      payload: { is_volume_muted: nextMuted },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => {
        const muted = typeof entity?.mediaMuted === 'boolean'
          ? entity.mediaMuted
          : toBoolean(entity?.rawAttributes?.is_volume_muted);
        return muted === nextMuted;
      },
      errorMessage: t('command.media.mute'),
    });
  };

  const toggleMediaShuffle = (widget?: Widget) => {
    const { entityId, liveEntity } = resolveTarget(widget);
    if (!entityId) return;
    const nextShuffle = !(toBoolean(liveEntity?.rawAttributes?.shuffle) ?? false);
    runHaCoordinatedCommand({
      key: 'media-shuffle',
      entityId,
      domain: 'media_player',
      service: 'shuffle_set',
      payload: { shuffle: nextShuffle },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => {
        const shuffle = typeof entity?.shuffleEnabled === 'boolean'
          ? entity.shuffleEnabled
          : toBoolean(entity?.rawAttributes?.shuffle);
        return shuffle === nextShuffle;
      },
      errorMessage: t('command.media.shuffle'),
    });
  };

  const cycleMediaRepeatMode = (widget?: Widget) => {
    const { entityId, liveEntity } = resolveTarget(widget);
    if (!entityId) return;
    const currentRepeatMode = resolveMediaRepeatMode(liveEntity?.rawAttributes?.repeat ?? 'off');
    const nextRepeatMode: MediaRepeatMode =
      currentRepeatMode === 'off'
        ? 'all'
        : currentRepeatMode === 'all'
          ? 'one'
          : 'off';
    runHaCoordinatedCommand({
      key: 'media-repeat',
      entityId,
      domain: 'media_player',
      service: 'repeat_set',
      payload: { repeat: nextRepeatMode },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => resolveMediaRepeatMode(
        entity?.repeatMode ?? entity?.rawAttributes?.repeat,
      ) === nextRepeatMode,
      errorMessage: t('command.media.repeat'),
    });
  };

  const selectMediaSoundMode = (soundMode: string, widget?: Widget) => {
    const selectedSoundMode = soundMode.trim();
    const { entityId } = resolveTarget(widget);
    if (!selectedSoundMode || !entityId) return;
    runHaCoordinatedCommand({
      key: 'media-sound-mode',
      entityId,
      domain: 'media_player',
      service: 'select_sound_mode',
      payload: { sound_mode: selectedSoundMode },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => normalizeLower(
        toTrimmedString(entity?.soundMode) ?? toTrimmedString(entity?.rawAttributes?.sound_mode),
      ) === normalizeLower(selectedSoundMode),
      errorMessage: t('command.media.soundMode'),
    });
  };

  return {
    toggleMediaPlayback,
    toggleMediaPower,
    previousMediaTrack,
    nextMediaTrack,
    setMediaVolume,
    toggleMediaMute,
    toggleMediaShuffle,
    cycleMediaRepeatMode,
    selectMediaSoundMode,
  };
}

/**
 * The same transport, addressed by entity instead of by dashboard widget.
 *
 * The Media page has no widgets: it builds its cards straight from the entity
 * registry, and one card may cover several entities at once, so every command
 * names the entity that has to receive it. Everything still goes through
 * `runHaCoordinatedCommand`, which confirms against the resulting state and
 * rolls the interface back when the confirmation never arrives.
 *
 * Every command is a no-op while Home Assistant is unreachable. There is no
 * local fallback here on purpose: a page that pretends a speaker started
 * playing while offline is worse than one that does nothing.
 */
export function useMediaEntityCommands({
  isHaConnected,
  haStatesForUi,
  runHaCoordinatedCommand,
}: {
  isHaConnected: boolean;
  haStatesForUi: MockEntityStateMap;
  runHaCoordinatedCommand: RunHaCoordinatedCommand;
}) {
  const { t } = useI18n();

  const readEntity = (entityId: string) => (isHaConnected ? haStatesForUi[entityId] : undefined);

  const readState = (entityId: string) => {
    const entity = readEntity(entityId);
    return resolveMediaState(entity?.state ?? entity?.stateLabel);
  };

  const run = (args: HaCoordinatedCommandArgs) => {
    if (!isHaConnected || !args.entityId) {
      return;
    }
    void runHaCoordinatedCommand(args);
  };

  const toggleEntityPlayback = (entityId: string) => {
    const mediaState = readState(entityId);
    if (mediaState === 'off' || mediaState === 'standby') {
      run({
        key: 'media-playback',
        entityId,
        domain: 'media_player',
        service: 'turn_on',
        timeoutMs: MEDIA_COMMAND_TTL_MS,
        confirm: (entity) =>
          !['off', 'standby', 'unavailable', 'unknown'].includes(
            resolveMediaState(toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel)),
          ),
        errorMessage: t('command.media.power'),
      });
      return;
    }
    const expectedState = mediaState === 'playing' ? 'paused' : 'playing';
    run({
      key: 'media-playback',
      entityId,
      domain: 'media_player',
      service: 'media_play_pause',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) =>
        resolveMediaState(toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel)) ===
        expectedState,
      errorMessage: t('command.media.playback'),
    });
  };

  const toggleEntityPower = (entityId: string) => {
    const mediaState = readState(entityId);
    const shouldTurnOn = ['idle', 'unavailable', 'unknown', 'off', 'standby'].includes(mediaState);
    run({
      key: 'media-power',
      entityId,
      domain: 'media_player',
      service: shouldTurnOn ? 'turn_on' : 'turn_off',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => {
        const nextState = resolveMediaState(
          toTrimmedString(entity?.state) ?? toTrimmedString(entity?.stateLabel),
        );
        return shouldTurnOn
          ? !['off', 'standby', 'unavailable', 'unknown'].includes(nextState)
          : ['off', 'standby'].includes(nextState);
      },
      errorMessage: t('command.media.state'),
    });
  };

  const previousEntityTrack = (entityId: string) => {
    run({
      key: 'media-previous',
      entityId,
      domain: 'media_player',
      service: 'media_previous_track',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirmation: 'service_response',
      errorMessage: t('command.media.previous'),
    });
  };

  const nextEntityTrack = (entityId: string) => {
    run({
      key: 'media-next',
      entityId,
      domain: 'media_player',
      service: 'media_next_track',
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirmation: 'service_response',
      errorMessage: t('command.media.next'),
    });
  };

  const setEntityVolume = (entityId: string, nextVolume: number) => {
    const safeVolume = clamp(Math.round(nextVolume), 0, 100);
    run({
      key: 'media-volume',
      entityId,
      domain: 'media_player',
      service: 'volume_set',
      payload: { volume_level: safeVolume / 100 },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) => almostEqual(toFiniteNumber(entity?.volumeLevel), safeVolume, 1),
      errorMessage: t('command.media.volume'),
    });
  };

  const toggleEntityMute = (entityId: string) => {
    const entity = readEntity(entityId);
    const currentMuted =
      typeof entity?.mediaMuted === 'boolean'
        ? entity.mediaMuted
        : toBoolean(entity?.rawAttributes?.is_volume_muted) ?? false;
    const nextMuted = !currentMuted;
    run({
      key: 'media-mute',
      entityId,
      domain: 'media_player',
      service: 'volume_mute',
      payload: { is_volume_muted: nextMuted },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (candidate) => {
        const muted =
          typeof candidate?.mediaMuted === 'boolean'
            ? candidate.mediaMuted
            : toBoolean(candidate?.rawAttributes?.is_volume_muted);
        return muted === nextMuted;
      },
      errorMessage: t('command.media.mute'),
    });
  };

  const seekEntityPosition = (
    entityId: string,
    positionSeconds: number,
    durationSeconds: number,
  ) => {
    if (!(durationSeconds > 0)) {
      return;
    }
    const safePosition = clamp(Math.round(positionSeconds), 0, Math.round(durationSeconds));
    run({
      key: 'media-seek',
      entityId,
      domain: 'media_player',
      service: 'media_seek',
      payload: { seek_position: safePosition },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) =>
        almostEqual(
          toFiniteNumber(entity?.mediaPosition) ?? toFiniteNumber(entity?.rawAttributes?.media_position),
          safePosition,
          4,
        ),
      errorMessage: t('command.media.seek'),
    });
  };

  const toggleEntityShuffle = (entityId: string) => {
    const entity = readEntity(entityId);
    const currentShuffle =
      typeof entity?.shuffleEnabled === 'boolean'
        ? entity.shuffleEnabled
        : toBoolean(entity?.rawAttributes?.shuffle) ?? false;
    const nextShuffle = !currentShuffle;
    run({
      key: 'media-shuffle',
      entityId,
      domain: 'media_player',
      service: 'shuffle_set',
      payload: { shuffle: nextShuffle },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (candidate) => {
        const shuffle =
          typeof candidate?.shuffleEnabled === 'boolean'
            ? candidate.shuffleEnabled
            : toBoolean(candidate?.rawAttributes?.shuffle);
        return shuffle === nextShuffle;
      },
      errorMessage: t('command.media.shuffle'),
    });
  };

  const cycleEntityRepeatMode = (entityId: string) => {
    const entity = readEntity(entityId);
    const currentRepeatMode = resolveMediaRepeatMode(
      entity?.repeatMode ?? entity?.rawAttributes?.repeat ?? 'off',
    );
    const nextRepeatMode: MediaRepeatMode =
      currentRepeatMode === 'off' ? 'all' : currentRepeatMode === 'all' ? 'one' : 'off';
    run({
      key: 'media-repeat',
      entityId,
      domain: 'media_player',
      service: 'repeat_set',
      payload: { repeat: nextRepeatMode },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (candidate) =>
        resolveMediaRepeatMode(candidate?.repeatMode ?? candidate?.rawAttributes?.repeat) ===
        nextRepeatMode,
      errorMessage: t('command.media.repeat'),
    });
  };

  const selectEntitySource = (entityId: string, source: string) => {
    const selectedSource = source.trim();
    if (!selectedSource) {
      return;
    }
    run({
      key: 'media-source',
      entityId,
      domain: 'media_player',
      service: 'select_source',
      payload: { source: selectedSource },
      timeoutMs: MEDIA_COMMAND_TTL_MS,
      confirm: (entity) =>
        normalizeLower(
          toTrimmedString(entity?.source) ?? toTrimmedString(entity?.rawAttributes?.source),
        ) === normalizeLower(selectedSource),
      errorMessage: t('command.media.source'),
    });
  };

  return {
    toggleEntityPlayback,
    toggleEntityPower,
    previousEntityTrack,
    nextEntityTrack,
    setEntityVolume,
    toggleEntityMute,
    seekEntityPosition,
    toggleEntityShuffle,
    cycleEntityRepeatMode,
    selectEntitySource,
  };
}
