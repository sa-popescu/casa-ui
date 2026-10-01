import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LATE_CONFIRMATION_WINDOW_MS,
  DEFAULT_SLOW_COMMAND_GRACE_MS,
  useDeviceCommandCoordinator,
} from './useDeviceCommandCoordinator';
import { must } from '../test/must';

describe('useDeviceCommandCoordinator', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the entity state before confirming a command', async () => {
    const confirmed = vi.fn();
    const { result, rerender } = renderHook(
      ({ entities }) => useDeviceCommandCoordinator({ entities, isReliable: true }),
      { initialProps: { entities: { 'light.test': { state: 'off' } } } },
    );

    await act(async () => {
      expect(await result.current.run({
        entityId: 'light.test',
        domain: 'light',
        service: 'turn_on',
        send: async () => true,
        confirm: (entity) => entity?.state === 'on',
        onConfirmed: confirmed,
      })).toBe(true);
    });
    expect(result.current.statuses['light.turn_on:light.test']?.phase).toBe('awaiting_confirmation');

    rerender({ entities: { 'light.test': { state: 'on' } } });
    expect(result.current.statuses['light.turn_on:light.test']?.phase).toBe('confirmed');
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it('rolls optimistic state back when the service is rejected', async () => {
    const rollback = vi.fn();
    const { result } = renderHook(() =>
      useDeviceCommandCoordinator({ entities: { 'switch.test': { state: 'off' } }, isReliable: true }),
    );

    await act(async () => {
      expect(await result.current.run({
        entityId: 'switch.test',
        domain: 'switch',
        service: 'turn_on',
        send: async () => false,
        confirm: () => false,
        onRollback: rollback,
      })).toBe(false);
    });
    expect(result.current.statuses['switch.turn_on:switch.test']).toMatchObject({
      phase: 'error',
      rollbackReason: 'service_rejected',
    });
    expect(rollback).toHaveBeenCalledWith('service_rejected', { state: 'off' });
  });

  it('rolls back after a confirmation timeout', async () => {
    vi.useFakeTimers();
    const rollback = vi.fn();
    const { result } = renderHook(() =>
      useDeviceCommandCoordinator({ entities: { 'lock.test': { state: 'locked' } }, isReliable: true }),
    );

    await act(async () => {
      await result.current.run({
        entityId: 'lock.test',
        domain: 'lock',
        service: 'unlock',
        timeoutMs: 600,
        send: async () => true,
        confirm: (entity) => entity?.state === 'unlocked',
        onRollback: rollback,
      });
    });
    act(() => vi.advanceTimersByTime(601));
    // Past the usual wait it is only slow, still watched.
    expect(result.current.statuses['lock.unlock:lock.test']).toMatchObject({
      phase: 'awaiting_confirmation',
      slow: true,
    });
    expect(rollback).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(DEFAULT_SLOW_COMMAND_GRACE_MS));
    expect(result.current.statuses['lock.unlock:lock.test']).toMatchObject({
      phase: 'rollback',
      rollbackReason: 'confirmation_timeout',
    });
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it('confirms a slow device that answers during the grace period', async () => {
    vi.useFakeTimers();
    const rollback = vi.fn();
    const confirmed = vi.fn();
    const { result, rerender } = renderHook(
      ({ entities }) => useDeviceCommandCoordinator({ entities, isReliable: true }),
      { initialProps: { entities: { 'switch.fridge_express': { state: 'off' } } } },
    );
    await act(async () => {
      await result.current.run({
        entityId: 'switch.fridge_express',
        domain: 'switch',
        service: 'turn_on',
        timeoutMs: 4000,
        send: async () => true,
        confirm: (entity) => entity?.state === 'on',
        onConfirmed: confirmed,
        onRollback: rollback,
      });
    });
    act(() => vi.advanceTimersByTime(15_000));
    rerender({ entities: { 'switch.fridge_express': { state: 'on' } } });
    expect(result.current.statuses['switch.turn_on:switch.fridge_express']).toMatchObject({ phase: 'confirmed' });
    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
  });

  it('waits longer first for devices behind a cloud service', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useDeviceCommandCoordinator({
        entities: { 'switch.fridge_express': { state: 'off' } },
        isReliable: true,
        minimumTimeoutForEntity: () => 20_000,
      }),
    );
    await act(async () => {
      await result.current.run({
        entityId: 'switch.fridge_express',
        domain: 'switch',
        service: 'turn_on',
        timeoutMs: 4000,
        send: async () => true,
        confirm: (entity) => entity?.state === 'on',
      });
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(must(result.current.statuses['switch.turn_on:switch.fridge_express'], 'the fridge command status').slow).toBeUndefined();
    act(() => vi.advanceTimersByTime(10_001));
    expect(must(result.current.statuses['switch.turn_on:switch.fridge_express'], 'the fridge command status').slow).toBe(true);
  });

  it('confirms momentary commands from the accepted service response', async () => {
    const confirmed = vi.fn();
    const { result } = renderHook(() =>
      useDeviceCommandCoordinator({ entities: { 'media_player.test': { state: 'playing' } }, isReliable: true }),
    );

    await act(async () => {
      expect(await result.current.run({
        key: 'media-next:media_player.test',
        entityId: 'media_player.test',
        domain: 'media_player',
        service: 'media_next_track',
        confirmation: 'service_response',
        send: async () => true,
        onConfirmed: confirmed,
      })).toBe(true);
    });

    expect(result.current.statuses['media-next:media_player.test']?.phase).toBe('confirmed');
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it('does not send commands over an unreliable connection', async () => {
    const send = vi.fn(async () => true);
    const rollback = vi.fn();
    const { result } = renderHook(() =>
      useDeviceCommandCoordinator({ entities: {}, isReliable: false }),
    );

    await act(async () => {
      expect(await result.current.run({
        entityId: 'light.test',
        domain: 'light',
        service: 'turn_on',
        send,
        confirm: () => false,
        onRollback: rollback,
      })).toBe(false);
    });
    expect(send).not.toHaveBeenCalled();
    expect(result.current.statuses['light.turn_on:light.test']?.rollbackReason).toBe('connection_lost');
    expect(rollback).toHaveBeenCalledWith('connection_lost', undefined);
  });

  it('supersedes an older command with the same key and confirms only the latest value', async () => {
    const firstRollback = vi.fn();
    const secondConfirmed = vi.fn();
    const { result, rerender } = renderHook(
      ({ entities }) => useDeviceCommandCoordinator({ entities, isReliable: true }),
      { initialProps: { entities: { 'light.test': { state: 'on', brightness: 20 } } } },
    );

    await act(async () => {
      await result.current.run({
        key: 'light-brightness:light.test',
        entityId: 'light.test',
        domain: 'light',
        service: 'turn_on',
        send: async () => true,
        confirm: (entity) => entity?.brightness === 40,
        onRollback: firstRollback,
      });
      await result.current.run({
        key: 'light-brightness:light.test',
        entityId: 'light.test',
        domain: 'light',
        service: 'turn_on',
        send: async () => true,
        confirm: (entity) => entity?.brightness === 70,
        onConfirmed: secondConfirmed,
      });
    });

    expect(firstRollback).toHaveBeenCalledWith('superseded', { state: 'on', brightness: 20 });
    rerender({ entities: { 'light.test': { state: 'on', brightness: 70 } } });
    expect(result.current.statuses['light-brightness:light.test']?.phase).toBe('confirmed');
    expect(secondConfirmed).toHaveBeenCalledTimes(1);
  });

  it('rolls back an awaiting command when the connection becomes unreliable', async () => {
    const rollback = vi.fn();
    const { result, rerender } = renderHook(
      ({ reliable }) => useDeviceCommandCoordinator({
        entities: { 'cover.test': { state: 'closed' } },
        isReliable: reliable,
      }),
      { initialProps: { reliable: true } },
    );

    await act(async () => {
      await result.current.run({
        entityId: 'cover.test',
        domain: 'cover',
        service: 'open_cover',
        send: async () => true,
        confirm: (entity) => entity?.state === 'open',
        onRollback: rollback,
      });
    });
    rerender({ reliable: false });

    expect(result.current.statuses['cover.open_cover:cover.test']).toMatchObject({
      phase: 'rollback',
      rollbackReason: 'connection_lost',
    });
    expect(rollback).toHaveBeenCalledTimes(1);
  });
  describe('late confirmation', () => {
    async function timeOut(entities: Record<string, { state: string }>) {
      const rollback = vi.fn();
      const confirmed = vi.fn();
      const hook = renderHook(
        ({ current }) => useDeviceCommandCoordinator({ entities: current, isReliable: true }),
        { initialProps: { current: entities } },
      );
      await act(async () => {
        await hook.result.current.run({
          entityId: 'climate.lg',
          domain: 'climate',
          service: 'turn_on',
          timeoutMs: 1000,
          send: async () => true,
          confirm: (entity) => entity?.state === 'cool',
          onConfirmed: confirmed,
          onRollback: rollback,
        });
      });
      act(() => vi.advanceTimersByTime(1000 + DEFAULT_SLOW_COMMAND_GRACE_MS + 1));
      expect(hook.result.current.statuses['climate.turn_on:climate.lg']).toMatchObject({
        phase: 'rollback',
        rollbackReason: 'confirmation_timeout',
      });
      return { ...hook, rollback, confirmed };
    }

    it('clears the failure when the device reports the state after the timeout', async () => {
      vi.useFakeTimers();
      const { result, rerender, rollback, confirmed } = await timeOut({ 'climate.lg': { state: 'off' } });

      act(() => vi.advanceTimersByTime(20_000));
      rerender({ current: { 'climate.lg': { state: 'cool' } } });

      expect(result.current.statuses['climate.turn_on:climate.lg']).toMatchObject({
        phase: 'confirmed',
        late: true,
        rollbackReason: undefined,
      });
      // The rollback already ran; the late news changes only the status.
      expect(rollback).toHaveBeenCalledTimes(1);
      expect(confirmed).not.toHaveBeenCalled();
    });

    it('stops watching once the window has passed', async () => {
      vi.useFakeTimers();
      const { result, rerender } = await timeOut({ 'climate.lg': { state: 'off' } });

      act(() => vi.advanceTimersByTime(DEFAULT_LATE_CONFIRMATION_WINDOW_MS + 1));
      rerender({ current: { 'climate.lg': { state: 'cool' } } });

      expect(result.current.statuses['climate.turn_on:climate.lg']?.phase).toBe('rollback');
    });

    it('forgets the old command when a new one is sent to the same device', async () => {
      vi.useFakeTimers();
      const { result, rerender } = await timeOut({ 'climate.lg': { state: 'off' } });

      await act(async () => {
        await result.current.run({
          key: 'climate-temperature:climate.lg',
          entityId: 'climate.lg',
          domain: 'climate',
          service: 'set_temperature',
          send: async () => true,
          confirm: () => false,
        });
      });
      rerender({ current: { 'climate.lg': { state: 'cool' } } });

      expect(result.current.statuses['climate.turn_on:climate.lg']?.phase).toBe('rollback');
    });
  });
});
