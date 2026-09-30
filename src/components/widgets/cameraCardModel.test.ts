import { describe, expect, it } from 'vitest';
import { translateForLocale } from '../../i18n/I18nProvider';
import type { Widget } from '../../types/dashboardModels';
import { buildCameraCardModel, type Translate } from './cameraCardModel';

const widget = { id: 'camera-1', kind: 'camera', title: 'Ingresso', entityId: 'camera.ingresso' } as Widget;
const romanian: Translate = (key, parameters) => translateForLocale('ro', key, parameters);

describe('buildCameraCardModel status label', () => {
  it('speaks the language of the interface instead of fixed Italian and English words', () => {
    const label = (state: string) => buildCameraCardModel(widget, { state } as never, romanian).statusLabel;

    expect(label('streaming')).toBe('În direct');
    expect(label('idle')).toBe('În așteptare');
    expect(label('off')).toBe('Oprit');
    expect(label('unavailable')).toBe('Fără conexiune');
    expect(label('recording')).toBe('REC');
  });
});
