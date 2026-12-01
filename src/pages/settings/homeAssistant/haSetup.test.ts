import { describe, expect, it } from 'vitest';
import { parseHaFlowHandlers, parseHaFlowProgress, parseHaFlowView, parseHaUsers, isValidHaSetupMessage } from '../../../services/haSetupProtocol';
import { matchHandlers } from './HaAddIntegrationPage';
import { suggestUsername } from './HaUsersPage';
import { flowUserInput, initialFlowValues, unsupportedFields } from './haFlowValues';
import { haAddIntegrationInHaRoute, resolveHaSettingsLocation } from './haSettingsRoutes';

const FORM = {
  flow_id: '01JFLOW',
  handler: 'hue',
  name: 'Philips Hue',
  type: 'form',
  step_id: 'manual',
  title: 'Pick Hue bridge',
  description: null,
  errors: { base: 'Cannot connect' },
  fields: [
    { name: 'host', label: 'Host', help: 'The address', required: true, kind: 'text', default: '10.0.0.2' },
    { name: 'port', label: 'Port', required: false, kind: 'number', default: 80, step: 1, min: 1, max: 65535 },
    { name: 'ssl', label: 'SSL', required: false, kind: 'boolean' },
    { name: 'mode', label: 'Mode', required: false, kind: 'select', options: [{ value: 'fast', label: 'Fast' }, { value: 3 }] },
    {
      name: 'advanced',
      label: 'Advanced',
      kind: 'section',
      collapsed: true,
      fields: [{ name: 'timeout', label: 'Timeout', required: false, kind: 'number', step: 'any' }],
    },
    { name: 'where', label: 'Where', required: false, kind: 'unsupported', selector: 'location' },
    { name: '../evil', label: 'x', kind: 'text' },
  ],
};

describe('a setup step', () => {
  const view = parseHaFlowView(FORM)!;

  it('reads the step and leaves out what is not a field', () => {
    expect(view.kind).toBe('form');
    expect(view.errors).toEqual({ base: 'Cannot connect' });
    expect(view.fields.map((field) => field.name)).toEqual(['host', 'port', 'ssl', 'mode', 'advanced', 'where']);
    expect(view.fields[3]?.options).toEqual([{ value: 'fast', label: 'Fast' }]);
    expect(view.fields[4]?.fields[0]?.step).toBe('any');
    expect(unsupportedFields(view.fields).map((field) => field.name)).toEqual(['where']);
  });

  it('starts from the defaults and answers with typed values', () => {
    const values = initialFlowValues(view.fields);
    expect(values.host).toBe('10.0.0.2');
    expect(values.port).toBe('80');
    expect(values.ssl).toBe(false);
    expect(flowUserInput(view.fields, { ...values, advanced: { timeout: '2,5' } })).toEqual({
      input: { host: '10.0.0.2', port: 80, ssl: false, advanced: { timeout: 2.5 } },
    });
  });

  it('names a missing or wrong field', () => {
    const values = initialFlowValues(view.fields);
    expect(flowUserInput(view.fields, { ...values, host: '  ' })).toMatchObject({ kind: 'missing', problem: { name: 'host' } });
    expect(flowUserInput(view.fields, { ...values, port: '70000' })).toMatchObject({ kind: 'invalid', problem: { name: 'port' } });
  });

  it('refuses an answer that is not a step', () => {
    expect(parseHaFlowView({ type: 'form' })).toBeNull();
    expect(parseHaFlowView({ flow_id: 'a', type: 'explode' })).toBeNull();
    expect(parseHaFlowView({ flow_id: 'a', type: 'external', url: 'javascript:alert(1)' })?.url).toBeNull();
  });

  it('sends only answers the bridge passes', () => {
    const built = flowUserInput(view.fields, initialFlowValues(view.fields));
    expect('input' in built && isValidHaSetupMessage({ type: 'casaui/ha/flow_step', flow_id: view.flowId, user_input: built.input })).toBe(true);
  });
});

describe('the lists', () => {
  it('reads the integrations and finds them by every word', () => {
    const handlers = parseHaFlowHandlers({
      handlers: [
        { domain: 'hue', handler: 'hue', name: 'Philips Hue', kind: 'integration' },
        { domain: 'template', handler: 'template', name: 'Template', kind: 'helper' },
        { domain: 'zha', handler: 'zha', name: 'Zigbee Home Automation', kind: 'integration' },
        { domain: 'bad', handler: '../x', name: 'Bad' },
      ],
    })!;
    expect(handlers.map((handler) => handler.domain)).toEqual(['hue', 'template', 'zha']);
    expect(matchHandlers(handlers, 'zigbee home').map((handler) => handler.domain)).toEqual(['zha']);
    expect(matchHandlers(handlers, '').map((handler) => handler.domain)).toEqual(['hue', 'zha', 'template']);
  });

  it('reads what was found and the accounts', () => {
    expect(parseHaFlowProgress({ flows: [{ flow_id: 'abc', handler: 'hue', name: 'Philips Hue', title: 'Hallway', can_ignore: true }, { flow_id: 'a/b' }] })).toEqual([
      { flowId: 'abc', handler: 'hue', name: 'Philips Hue', title: 'Hallway', canIgnore: true },
    ]);
    const users = parseHaUsers({ users: [{ id: 'u1', name: 'Andrei', username: 'andrei', admin: true, owner: true, me: true }, { id: '' }], i_am_owner: true })!;
    expect(users.iAmOwner).toBe(true);
    expect(users.users).toEqual([{ id: 'u1', name: 'Andrei', username: 'andrei', admin: true, owner: true, active: true, localOnly: false, me: true }]);
  });

  it('suggests a username Home Assistant takes', () => {
    expect(suggestUsername('Ștefan Ionescu')).toBe('stefanionescu');
    expect(suggestUsername('Ana-Maria.P')).toBe('ana-maria.p');
  });
});

describe('the addresses', () => {
  it('opens Home Assistant’s own dialog for one integration, and nothing else', () => {
    expect(resolveHaSettingsLocation(haAddIntegrationInHaRoute('hue'))).toMatchObject({
      kind: 'embed',
      page: { key: 'add-integration', path: '/config/integrations/dashboard/add?domain=hue' },
    });
    expect(resolveHaSettingsLocation('/settings/ha/open/add-integration/..%2Fx')).toBeNull();
    expect(resolveHaSettingsLocation('/settings/ha/open/add-integration/Hue')).toBeNull();
    expect(resolveHaSettingsLocation('/settings/ha/add-integration')).toEqual({ kind: 'page', page: 'add-integration' });
    expect(resolveHaSettingsLocation('/settings/ha/users')).toEqual({ kind: 'page', page: 'users' });
  });
});
