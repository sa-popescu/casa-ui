import React from 'react';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityDashboard } from './SecurityDashboard';

const deviceAuth = vi.hoisted(() => ({
  isEnrolled: false,
  authenticate: vi.fn(async () => false),
  verifyOrEnroll: vi.fn(async () => false),
  isBiometricAvailable: vi.fn(async () => false),
}));

vi.mock('../hooks/useDeviceAuth', () => ({
  useDeviceAuth: () => deviceAuth,
}));

const alarmEntityId = 'alarm_control_panel.home';
const baseAlarmEntity = {
  state: 'disarmed',
  rawAttributes: {
    friendly_name: 'Allarme Casa',
    code_format: 'number',
    code_arm_required: true,
    supported_features: 63,
  },
};

const alarmProfile = {
  widgetId: 'alarm-card',
  entityId: alarmEntityId,
  unlockCode: '1234',
  localExtraCode: '56',
  requireDeviceConfirmation: false,
};

function renderSecurity({
  entity = baseAlarmEntity,
  connected = true,
  onCallService = vi.fn(async () => true),
  profile = alarmProfile,
  extraStates = {},
  sensorEntityOptions = [],
  cameraEntityOptions = [],
  canManageSecurity = false,
  onCallApi = undefined,
} = {}) {
  const props = {
    runtimeMode: 'real',
    haConnected: connected,
    haStates: { ...(entity ? { [alarmEntityId]: entity } : {}), ...extraStates },
    alarmEntityOptions: [alarmEntityId],
    alarmSecurityProfiles: profile ? [profile] : [],
    sensorEntityOptions,
    cameraEntityOptions,
    canManageSecurity,
    onCallService,
    onCallApi,
  };
  return { ...render(<SecurityDashboard {...props} />), props, onCallService };
}

function enterNumericCode(getByRole, code) {
  for (const digit of code) {
    fireEvent.click(getByRole('button', { name: digit }));
  }
}

describe('/security alarm authorization', () => {
  beforeEach(() => {
    window.localStorage.clear();
    deviceAuth.isEnrolled = false;
    deviceAuth.authenticate.mockClear();
    deviceAuth.isBiometricAvailable.mockResolvedValue(false);
  });

  afterEach(cleanup);

  it('does not present invented security events', async () => {
    const view = renderSecurity({ onCallApi: vi.fn(async () => []) });

    await view.findByText('No security events in the last 24 hours.');
    expect(view.queryByText('Motion detected')).toBeNull();
    expect(view.queryByText('Alarm armed')).toBeNull();
  });

  it('lists the last day of alarm, lock and sensor changes from the Home Assistant logbook', async () => {
    const nowSeconds = Date.now() / 1000;
    const onCallApi = vi.fn(async (message) => (message.type === 'logbook/get_events'
      ? [
        { when: nowSeconds - 60, entity_id: 'binary_sensor.front_door', state: 'on' },
        { when: nowSeconds - 120, entity_id: 'binary_sensor.kitchen_smoke', state: 'off' },
        { when: nowSeconds - 180, entity_id: 'lock.front', state: 'unlocked' },
        { when: nowSeconds - 240, entity_id: alarmEntityId, state: 'armed_home', context_user_id: 'user-1' },
      ]
      : null));
    const view = renderSecurity({
      onCallApi,
      sensorEntityOptions: ['binary_sensor.front_door', 'binary_sensor.kitchen_smoke'],
      extraStates: {
        'binary_sensor.front_door': { state: 'on', rawAttributes: { friendly_name: 'Front door', device_class: 'door' } },
        'binary_sensor.kitchen_smoke': { state: 'off', rawAttributes: { friendly_name: 'Kitchen smoke', device_class: 'smoke' } },
        'lock.front': { state: 'unlocked', rawAttributes: { friendly_name: 'Front lock' } },
        'person.andrei': { state: 'home', rawAttributes: { friendly_name: 'Andrei', user_id: 'user-1' } },
      },
    });

    const events = await view.findByRole('region', { name: 'Recent events' });
    await within(events).findByText('Front lock');
    expect(within(events).getByText('Front door')).toBeTruthy();
    expect(within(events).getByText('Open')).toBeTruthy();
    // A quiet smoke detector reads OK, never "Closed".
    expect(within(events).getByText('OK')).toBeTruthy();
    expect(within(events).getByText('Unlocked')).toBeTruthy();
    expect(within(events).getByText(/by Andrei/)).toBeTruthy();

    const [request] = onCallApi.mock.calls.find(([message]) => message.type === 'logbook/get_events');
    expect(request.entity_ids).toEqual([alarmEntityId, 'lock.front', 'binary_sensor.front_door', 'binary_sensor.kitchen_smoke']);
  });

  it('validates the combined local credential and sends only the HA PIN', async () => {
    const { getByRole, findAllByText, findByText, queryByText, onCallService } = renderSecurity();

    await findAllByText('Disarmed');
    fireEvent.click(getByRole('radio', { name: 'Home' }));

    expect(queryByText(/non valido/i)).toBeNull();
    enterNumericCode(getByRole, '999956');
    fireEvent.click(getByRole('button', { name: 'Confirm' }));

    await findByText('Command not authorized or not completed.');
    expect(onCallService).not.toHaveBeenCalled();

    fireEvent.click(getByRole('button', { name: 'Clear' }));
    enterNumericCode(getByRole, '123456');
    fireEvent.click(getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(onCallService).toHaveBeenCalledWith('alarm_control_panel', 'alarm_arm_home', {
        entity_id: alarmEntityId,
        code: '1234',
      });
    });
    expect(deviceAuth.authenticate).not.toHaveBeenCalled();
  });

  it('waits for the Home Assistant state before presenting the command as confirmed', async () => {
    const view = renderSecurity({ profile: null });

    await view.findAllByText('Disarmed');
    fireEvent.click(view.getByRole('radio', { name: 'Home' }));
    enterNumericCode(view.getByRole, '1234');
    fireEvent.click(view.getByRole('button', { name: 'Confirm' }));

    await view.findByText(/Waiting for Home Assistant to confirm/i);
    expect(view.getAllByText('Disarmed').length).toBeGreaterThan(0);

    view.rerender(
      <SecurityDashboard
        {...view.props}
        haStates={{ [alarmEntityId]: { ...baseAlarmEntity, state: 'armed_home' } }}
      />,
    );

    await view.findByText(/State confirmed: Armed home/i);
    expect(view.getAllByText('Armed home').length).toBeGreaterThan(0);
  });

  it('gives configured device confirmation precedence and uses the stored HA PIN after success', async () => {
    deviceAuth.isEnrolled = true;
    deviceAuth.isBiometricAvailable.mockResolvedValue(true);
    deviceAuth.authenticate.mockResolvedValueOnce(true);
    const onCallService = vi.fn(async () => true);
    const securedProfile = { ...alarmProfile, requireDeviceConfirmation: true };
    const view = renderSecurity({ profile: securedProfile, onCallService });

    await view.findAllByText('Disarmed');
    await waitFor(() => expect(deviceAuth.isBiometricAvailable).toHaveBeenCalled());
    fireEvent.click(view.getByRole('radio', { name: 'Home' }));

    await waitFor(() => expect(deviceAuth.authenticate).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(onCallService).toHaveBeenCalledWith('alarm_control_panel', 'alarm_arm_home', {
        entity_id: alarmEntityId,
        code: '1234',
      });
    });
  });

  it('uses the HA entity rules directly when no Alarm card or code requirement exists', async () => {
    const onCallService = vi.fn(async () => true);
    const entityWithoutCode = {
      ...baseAlarmEntity,
      rawAttributes: {
        friendly_name: 'Allarme senza codice',
        code_arm_required: false,
        supported_features: 3,
      },
    };
    const view = renderSecurity({ entity: entityWithoutCode, profile: null, onCallService });

    await view.findAllByText('Disarmed');
    fireEvent.click(view.getByRole('radio', { name: 'Home' }));

    await waitFor(() => {
      expect(onCallService).toHaveBeenCalledWith('alarm_control_panel', 'alarm_arm_home', {
        entity_id: alarmEntityId,
      });
    });
    expect(view.queryByText('Secure confirmation')).toBeNull();
  });

  it('never lets SOS bypass the explicit danger confirmation and the configured Alarm credential', async () => {
    const onCallService = vi.fn(async () => true);
    const view = renderSecurity({ onCallService });

    await view.findAllByText('Disarmed');
    fireEvent.click(view.getByRole('button', { name: 'SOS' }));
    await view.findByRole('heading', { name: 'Trigger the SOS emergency?' });
    expect(onCallService).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole('button', { name: 'Trigger SOS' }));
    await view.findByText('Secure confirmation');
    enterNumericCode(view.getByRole, '123456');
    fireEvent.click(view.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(onCallService).toHaveBeenCalledWith('alarm_control_panel', 'alarm_trigger', {
        entity_id: alarmEntityId,
        code: '1234',
      });
    });
  });

  it('fails closed while Home Assistant is disconnected', async () => {
    const onCallService = vi.fn(async () => true);
    const { getByRole, findAllByText } = renderSecurity({ connected: false, onCallService });

    await findAllByText('Unavailable');
    const primaryControl = getByRole('button', { name: /Unavailable/i });
    expect(primaryControl.disabled).toBe(true);
    expect(onCallService).not.toHaveBeenCalled();
  });

  it('discovers registry cameras and falls back to unclassified binary sensors', async () => {
    window.localStorage.setItem('ha.dashboard.security.visibleSensorEntityIds', '[]');
    window.localStorage.setItem('ha.dashboard.security.visibleCameraEntityIds', '[]');

    const view = renderSecurity({
      extraStates: {
        'binary_sensor.contatto_ausiliario': {
          state: 'off',
          rawAttributes: { friendly_name: 'Contatto ausiliario' },
        },
      },
      sensorEntityOptions: ['binary_sensor.contatto_ausiliario'],
      cameraEntityOptions: ['camera.ingresso'],
    });

    await view.findByText('Contatto ausiliario');
    await view.findByText('Ingresso');
    expect(view.queryByText('No sensor available.')).toBeNull();
    expect(view.queryByText('No camera found in Home Assistant.')).toBeNull();
  });

  it('keeps an explicit v2 empty selection empty', async () => {
    window.localStorage.setItem(
      'ha.dashboard.security.visibleCameraEntityIds',
      JSON.stringify({ version: 2, mode: 'custom', ids: [] }),
    );

    const view = renderSecurity({ cameraEntityOptions: ['camera.ingresso'] });

    await view.findByText('No camera found in Home Assistant.');
    expect(view.queryByText('Ingresso')).toBeNull();
  });

  it('keeps the saved sensor selection while Home Assistant registries load progressively', async () => {
    const firstSensorId = 'binary_sensor.front_door';
    const secondSensorId = 'binary_sensor.garage_door';
    window.localStorage.setItem(
      'ha.dashboard.security.visibleSensorEntityIds',
      JSON.stringify({ version: 2, mode: 'custom', ids: [firstSensorId, secondSensorId] }),
    );
    const extraStates = {
      [firstSensorId]: {
        state: 'off',
        rawAttributes: { friendly_name: 'Porta ingresso', device_class: 'door' },
      },
      [secondSensorId]: {
        state: 'off',
        rawAttributes: { friendly_name: 'Porta garage', device_class: 'door' },
      },
    };
    const view = renderSecurity({ extraStates, sensorEntityOptions: [firstSensorId] });

    await view.findByText('Porta ingresso');
    expect(view.queryByText('Porta garage')).toBeNull();

    view.rerender(
      <SecurityDashboard
        {...view.props}
        sensorEntityOptions={[firstSensorId, secondSensorId]}
      />,
    );

    await view.findByText('Porta garage');
    expect(JSON.parse(window.localStorage.getItem('ha.dashboard.security.visibleSensorEntityIds'))).toEqual({
      version: 2,
      mode: 'custom',
      ids: [firstSensorId, secondSensorId],
    });
  });

  it('opens a security camera in the shared fullscreen viewer', async () => {
    const cameraEntityId = 'camera.ingresso';
    const view = renderSecurity({
      cameraEntityOptions: [cameraEntityId],
      extraStates: {
        [cameraEntityId]: {
          state: 'streaming',
          rawAttributes: { friendly_name: 'Ingresso principale' },
          supportedFeatures: 2,
        },
      },
    });

    fireEvent.click(await view.findByRole('button', { name: 'Open Ingresso principale' }));

    await view.findByRole('dialog', { name: 'Ingresso principale' });
    expect(view.getByRole('button', { name: 'Close camera' })).toBeTruthy();
  });

  it('offers a permission-gated local edit mode for the mobile security page', async () => {
    const restrictedView = renderSecurity();
    await restrictedView.findAllByText('Disarmed');
    expect(restrictedView.queryByRole('button', { name: 'Edit security' })).toBeNull();
    restrictedView.unmount();

    const adminView = renderSecurity({ canManageSecurity: true });
    await adminView.findAllByText('Disarmed');
    fireEvent.click(adminView.getByRole('button', { name: 'Edit security' }));

    await adminView.findByText('Security settings');
    expect(adminView.queryByRole('button', { name: /\b(Disarm|Arm)\b/i })).toBeNull();

    fireEvent.click(adminView.getByRole('button', { name: 'Finish editing security' }));
    await adminView.findAllByText('Disarmed');
  });

  it('opens the complete nested sensor page from the clickable perimeter title', async () => {
    const sensorIds = Array.from({ length: 6 }, (_, index) => `binary_sensor.door_${index + 1}`);
    const extraStates = Object.fromEntries(sensorIds.map((entityId, index) => [
      entityId,
      {
        state: 'off',
        rawAttributes: { friendly_name: `Porta ${index + 1}`, device_class: 'door' },
      },
    ]));
    const view = renderSecurity({ extraStates, sensorEntityOptions: sensorIds });

    fireEvent.click(await view.findByRole('button', { name: 'Perimeter' }));

    await view.findByRole('button', { name: 'Back' });
    await view.findByText('Perimeter sensors');
    expect(window.location.pathname).toBe('/security/sensors');
    expect(view.getAllByText('Porta 6').length).toBeGreaterThan(0);
  });
});
