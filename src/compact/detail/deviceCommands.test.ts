import { describe, expect, it, vi } from 'vitest';
import { at } from '../../test/must';
import type { HaEntityStateMap } from '../../types/ha';
import { createDeviceCommands, type CoordinatedCommand } from './deviceCommands';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${params.name}` : key);

function setup(states: HaEntityStateMap) {
  const sent: CoordinatedCommand[] = [];
  const run = vi.fn(async (command: CoordinatedCommand) => {
    sent.push(command);
    return true;
  });
  return { commands: createDeviceCommands({ getStates: () => states, run, t }), sent };
}

describe('createDeviceCommands', () => {
  it('runs a scene, a script and a button with the service each one has, confirmed by Home Assistant accepting it', async () => {
    const { commands, sent } = setup({ 'scene.movie': { state: 'unknown', rawAttributes: { friendly_name: 'Movie' } } });
    await commands.runAction('scene.movie');
    await commands.runAction('script.goodnight');
    await commands.runAction('button.feed');
    await commands.runAction('input_button.bell');
    expect(sent.map(({ domain, service }) => `${domain}.${service}`)).toEqual([
      'scene.turn_on',
      'script.turn_on',
      'button.press',
      'input_button.press',
    ]);
    expect(sent.every((command) => command.confirmation === 'service_response')).toBe(true);
    expect(at(sent, 0).errorMessage).toBe('detailDevices.command.rejected:Movie');
  });

  it('sets numbers and options and waits for the device to report them', async () => {
    const { commands, sent } = setup({ 'input_number.level': { state: '20', rawAttributes: { step: 5 } } });
    await commands.setNumber('input_number.level', 35);
    await commands.selectOption('select.mode', 'eco');
    expect(sent[0]).toMatchObject({ domain: 'input_number', service: 'set_value', payload: { value: 35 } });
    expect(at(sent, 0).confirm?.({ state: '35' })).toBe(true);
    expect(at(sent, 0).confirm?.({ state: '20' })).toBe(false);
    expect(sent[1]).toMatchObject({ domain: 'select', service: 'select_option', payload: { option: 'eco' } });
    expect(at(sent, 1).confirm?.({ state: 'eco' })).toBe(true);
  });

  it('drives a humidifier and a water heater with their own services', async () => {
    const { commands, sent } = setup({ 'humidifier.lv600s': { state: 'on' }, 'water_heater.boiler': { state: 'off' } });
    await commands.toggleHumidifier('humidifier.lv600s');
    await commands.setHumidity('humidifier.lv600s', 55);
    await commands.setHumidifierMode('humidifier.lv600s', 'sleep');
    await commands.toggleWaterHeater('water_heater.boiler');
    await commands.setWaterTemperature('water_heater.boiler', 52);
    await commands.setOperationMode('water_heater.boiler', 'eco');
    await commands.setAwayMode('water_heater.boiler', true);
    expect(sent.map(({ domain, service, payload }) => [`${domain}.${service}`, payload])).toEqual([
      ['humidifier.turn_off', undefined],
      ['humidifier.set_humidity', { humidity: 55 }],
      ['humidifier.set_mode', { mode: 'sleep' }],
      ['water_heater.turn_on', undefined],
      ['water_heater.set_temperature', { temperature: 52 }],
      ['water_heater.set_operation_mode', { operation_mode: 'eco' }],
      ['water_heater.set_away_mode', { away_mode: true }],
    ]);
  });

  it('stops a moving valve from the tile, and hands over when it cannot stop', () => {
    const { commands, sent } = setup({
      'valve.water': { state: 'closing', rawAttributes: { supported_features: 15 } },
      'valve.simple': { state: 'opening', rawAttributes: { supported_features: 3 } },
      'valve.closed': { state: 'closed', rawAttributes: { supported_features: 3 } },
    });
    expect(commands.toggleValve('valve.water')).toBe(true);
    expect(commands.toggleValve('valve.simple')).toBe(false);
    expect(commands.toggleValve('valve.closed')).toBe(true);
    expect(sent.map(({ service }) => service)).toEqual(['stop_valve', 'open_valve']);
  });

  it('sounds a siren with the chosen tone and silences it', async () => {
    const { commands, sent } = setup({});
    await commands.sirenOn('siren.hall', 'alarm');
    await commands.sirenOn('siren.hall');
    await commands.sirenOff('siren.hall');
    expect(sent.map(({ service, payload }) => [service, payload])).toEqual([
      ['turn_on', { tone: 'alarm' }],
      ['turn_on', {}],
      ['turn_off', undefined],
    ]);
  });

  it('moves music by joining the target to the playing player, then taking that player out', async () => {
    const { commands, sent } = setup({});
    await commands.groupMedia({ kind: 'move', source: 'media_player.living', target: 'media_player.kitchen' });
    expect(sent.map(({ entityId, service, payload }) => [entityId, service, payload])).toEqual([
      ['media_player.living', 'join', { group_members: ['media_player.kitchen'] }],
      ['media_player.living', 'unjoin', undefined],
    ]);
    // The leader leaves straight after, so the join counts once accepted.
    expect(at(sent, 0).confirmation).toBe('service_response');
    expect(at(sent, 1).confirm?.({ state: 'idle', rawAttributes: { group_members: ['media_player.living'] } })).toBe(true);
  });

  it('keeps both rooms playing when the move is refused at the join', async () => {
    const sent: CoordinatedCommand[] = [];
    const run = vi.fn(async (command: CoordinatedCommand) => {
      sent.push(command);
      return false;
    });
    const commands = createDeviceCommands({ getStates: () => ({}), run, t });
    await expect(
      commands.groupMedia({ kind: 'move', source: 'media_player.living', target: 'media_player.kitchen' }),
    ).resolves.toBe(false);
    expect(sent.map(({ service }) => service)).toEqual(['join']);
  });

  it('adds a room by joining it, confirmed when the player lists it, and leaves a group with unjoin', async () => {
    const { commands, sent } = setup({});
    await commands.groupMedia({ kind: 'add', source: 'media_player.living', target: 'media_player.kitchen' });
    await commands.groupMedia({ kind: 'leave', source: 'media_player.kitchen' });
    expect(sent.map(({ entityId, service }) => [entityId, service])).toEqual([
      ['media_player.living', 'join'],
      ['media_player.kitchen', 'unjoin'],
    ]);
    expect(at(sent, 0).confirmation).toBe('entity_state');
    expect(at(sent, 0).confirm?.({ state: 'playing', groupMembers: ['media_player.living', 'media_player.kitchen'] })).toBe(true);
    expect(at(sent, 0).confirm?.({ state: 'playing', groupMembers: ['media_player.living'] })).toBe(false);
    expect(at(sent, 0).errorMessage).toBe('command.media.join');
    expect(at(sent, 1).errorMessage).toBe('command.media.leave');
  });
});
