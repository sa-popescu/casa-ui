// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDeviceInfo, type DeviceInfo } from '../../services/deviceProtocol';
import { orderH264First } from './deviceCamera';
import { DeviceCameraViewer } from './DeviceCameraViewer';

// The player itself needs Home Assistant's page around it; a marker is enough
// to see when the viewer starts it.
vi.mock('../../components/camera/LiveCameraSurface', () => ({
  LiveCameraSurface: ({ streamName }: { streamName: string }) => <div data-testid="live-camera">{streamName}</div>,
}));
vi.mock('../../hooks/useHaPanelBridgeConnection', () => ({
  useHaPanelBridgeConnection: () => ({
    status: 'connected',
    hassUrl: '',
    supportsWebrtcSigning: true,
    callApi: async () => null,
    callService: async () => true,
  }),
}));

const ID = '0123456789abcdef0123456789abcdef';

function tablet(camera: 'off' | 'live' | 'blocked'): DeviceInfo {
  const device = parseDeviceInfo({
    device_id: ID,
    name: 'Tablet',
    entity_id: 'media_player.casa_ui_tablet',
    online: true,
    camera_stream: 'tablet_camera',
    state: { camera },
  });
  if (!device) throw new Error('The sample device did not parse.');
  return device;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DeviceCameraViewer', () => {
  it('asks the device for its camera, and starts the player only once the device sends', () => {
    const onCommand = vi.fn();
    const onRefresh = vi.fn();
    const props = { stream: 'tablet_camera', onCommand, onRefresh, onClose: () => undefined };
    const { rerender, unmount } = render(<DeviceCameraViewer device={tablet('off')} {...props} />);

    expect(onCommand).toHaveBeenCalledWith('camera_on');
    // go2rtc refuses a viewer that comes before the picture: no player yet.
    expect(screen.queryByTestId('live-camera')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Waiting for the camera');

    // Meanwhile it asks often whether the device sends.
    act(() => {
      vi.advanceTimersByTime(3_200);
    });
    expect(onRefresh).toHaveBeenCalledTimes(2);

    rerender(<DeviceCameraViewer device={tablet('live')} {...props} />);
    expect(screen.getByTestId('live-camera').textContent).toBe('tablet_camera');
    expect(screen.queryByRole('status')).toBeNull();
    onRefresh.mockClear();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    unmount();
    expect(onCommand).toHaveBeenLastCalledWith('camera_off');
  });

  it('says why there is no picture when the browser of the device refused its camera', () => {
    render(<DeviceCameraViewer device={tablet('blocked')} stream="tablet_camera" onCommand={() => undefined} onClose={() => undefined} />);
    expect(screen.queryByTestId('live-camera')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('refused the camera');
  });
});

describe('orderH264First', () => {
  it('puts H.264 ahead and keeps the order of the rest', () => {
    const codecs = [
      { mimeType: 'video/VP8' },
      { mimeType: 'video/rtx' },
      { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=42e01f' },
      { mimeType: 'video/VP9' },
      { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=640c1f' },
    ];
    expect(orderH264First(codecs).map((codec) => codec.mimeType)).toEqual([
      'video/H264', 'video/H264', 'video/VP8', 'video/rtx', 'video/VP9',
    ]);
    expect(orderH264First([{ mimeType: 'video/VP8' }])).toEqual([{ mimeType: 'video/VP8' }]);
  });
});
