import { describe, expect, it } from 'vitest';
import type { Widget } from '../../types/dashboardModels';
import { describeTile, type Translate } from './tileModel';

const t: Translate = (key) => key;
const format = (value: number) => String(value);
const fan: Widget = {
  id: 'fan.bedroom',
  kind: 'fan',
  title: 'Fan',
  entityId: 'fan.bedroom',
  status: '',
  isOn: false,
  layout: { i: 'fan.bedroom', x: 0, y: 0, w: 1, h: 1 },
};

describe('fan tile', () => {
  it('follows the reported state when nothing is awaited', () => {
    expect(describeTile(fan, { state: 'on' }, t, format).isOn).toBe(true);
    expect(describeTile(fan, { state: 'off' }, t, format).isOn).toBe(false);
  });

  it('shows a command on its way, the way a light or a plug does', () => {
    expect(describeTile(fan, { state: 'off', toggleOn: true }, t, format).isOn).toBe(true);
    expect(describeTile(fan, { state: 'on', toggleOn: false }, t, format).isOn).toBe(false);
  });
});
