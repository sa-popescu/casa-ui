import React from 'react';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityDashboard } from './SecurityDashboard';
import { EMPTY_SECURITY_PRESENTATION } from '../services/sharedPresentationSettings';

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
const SENSOR_STORAGE_KEY = 'ha.dashboard.security.visibleSensorEntityIds';

const states = {
  [alarmEntityId]: {
    state: 'disarmed',
    rawAttributes: { friendly_name: 'Allarme Casa', supported_features: 3 },
  },
  'binary_sensor.back_door': {
    state: 'off',
    rawAttributes: { friendly_name: 'Back door', device_class: 'door' },
  },
  'binary_sensor.front_door': {
    state: 'unavailable',
    rawAttributes: { friendly_name: 'Front door', device_class: 'door' },
  },
  'binary_sensor.hall_motion': {
    state: 'on',
    rawAttributes: { friendly_name: 'Hall motion', device_class: 'motion' },
  },
  'binary_sensor.kitchen_smoke': {
    state: 'off',
    rawAttributes: { friendly_name: 'Kitchen smoke', device_class: 'smoke' },
  },
};
const sensorIds = Object.keys(states).filter((entityId) => entityId.startsWith('binary_sensor.'));

function renderSecurity(props = {}) {
  return render(
    <SecurityDashboard
      haConnected
      haStates={states}
      alarmEntityOptions={[alarmEntityId]}
      sensorEntityOptions={sensorIds}
      onCallService={vi.fn(async () => true)}
      {...props}
    />,
  );
}

function sensorRow(view, name) {
  return view.getByTitle(name).closest('.dashboard-content-surface-soft');
}

describe('/security perimeter sensors', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it('shows an unreachable door as unavailable, first, and never as closed', async () => {
    const view = renderSecurity();

    await view.findByTitle('Front door');
    const names = Array.from(view.container.querySelectorAll('p[title]')).map((node) => node.getAttribute('title'));
    expect(names[0]).toBe('Front door');

    const frontDoor = within(sensorRow(view, 'Front door'));
    expect(frontDoor.getByText('Unavailable')).toBeTruthy();
    expect(frontDoor.queryByText('Closed')).toBeNull();
  });

  it('labels each sensor by what it detects', async () => {
    const view = renderSecurity();

    await view.findByTitle('Hall motion');
    expect(within(sensorRow(view, 'Back door')).getByText('Closed')).toBeTruthy();
    expect(within(sensorRow(view, 'Hall motion')).getByText('Motion')).toBeTruthy();
    expect(within(sensorRow(view, 'Kitchen smoke')).getByText('OK')).toBeTruthy();
    expect(within(sensorRow(view, 'Kitchen smoke')).queryByText('Closed')).toBeNull();
    expect(within(sensorRow(view, 'Hall motion')).queryByText('Open')).toBeNull();
  });
});

describe('/security settings shared through Home Assistant', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it('shows the sensors the house configuration selects and mirrors them in the browser', async () => {
    const view = renderSecurity({
      sharedSecurityConfiguration: {
        ...EMPTY_SECURITY_PRESENTATION,
        visibleSensorEntityIds: ['binary_sensor.back_door'],
      },
      onPublishSecurityConfiguration: vi.fn(async () => ({ ok: true })),
    });

    await view.findByTitle('Back door');
    expect(view.queryByTitle('Hall motion')).toBeNull();
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(SENSOR_STORAGE_KEY))).toEqual({
      version: 2,
      mode: 'custom',
      ids: ['binary_sensor.back_door'],
    }));
  });

  it('publishes this browser selection once when the house has none', async () => {
    window.localStorage.setItem(
      SENSOR_STORAGE_KEY,
      JSON.stringify({ version: 2, mode: 'custom', ids: ['binary_sensor.hall_motion'] }),
    );
    const onPublishSecurityConfiguration = vi.fn(async () => ({ ok: true }));
    const view = renderSecurity({
      canManageSecurity: true,
      sharedSecurityConfiguration: EMPTY_SECURITY_PRESENTATION,
      onPublishSecurityConfiguration,
    });

    await view.findByTitle('Hall motion');
    await waitFor(() => expect(onPublishSecurityConfiguration).toHaveBeenCalledTimes(1));
    const applyChange = onPublishSecurityConfiguration.mock.calls[0][0];
    expect(applyChange(EMPTY_SECURITY_PRESENTATION)).toEqual({
      ...EMPTY_SECURITY_PRESENTATION,
      visibleSensorEntityIds: ['binary_sensor.hall_motion'],
    });
  });

  it('sends a picker change to the house configuration', async () => {
    const onPublishSecurityConfiguration = vi.fn(async () => ({ ok: true }));
    const house = {
      ...EMPTY_SECURITY_PRESENTATION,
      visibleSensorEntityIds: ['binary_sensor.back_door'],
    };
    const view = renderSecurity({
      isEditMode: true,
      canManageSecurity: true,
      sharedSecurityConfiguration: house,
      onPublishSecurityConfiguration,
    });

    const perimeter = view.getByText('Perimeter').closest('section');
    fireEvent.click(within(perimeter).getByRole('button', { name: /Select/ }));
    const dialog = await view.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Hall motion/ }));

    await waitFor(() => expect(onPublishSecurityConfiguration).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const applyChange = onPublishSecurityConfiguration.mock.calls[0][0];
    // Applied onto a newer house copy, it only adds the sensor that was ticked.
    expect(applyChange({ ...house, alarmEntityId: alarmEntityId })).toEqual({
      alarmEntityId,
      visibleSensorEntityIds: ['binary_sensor.back_door', 'binary_sensor.hall_motion'],
      visibleCameraEntityIds: null,
    });
  });

  it('says so when Home Assistant rejects the change, and shows the house value again', async () => {
    const onPublishSecurityConfiguration = vi.fn(async () => ({ ok: false, attemptedAt: 1, code: 'server_conflict' }));
    const view = renderSecurity({
      isEditMode: true,
      canManageSecurity: true,
      sharedSecurityConfiguration: {
        ...EMPTY_SECURITY_PRESENTATION,
        visibleSensorEntityIds: ['binary_sensor.back_door'],
      },
      onPublishSecurityConfiguration,
    });

    const perimeter = view.getByText('Perimeter').closest('section');
    fireEvent.click(within(perimeter).getByRole('button', { name: /Select/ }));
    const dialog = await view.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Hall motion/ }));

    const alerts = await view.findAllByText('Home Assistant did not save the change. Try again.', {}, { timeout: 2000 });
    expect(alerts.length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: /Hall motion/ }).getAttribute('aria-pressed')).toBe('false');
  });
});
