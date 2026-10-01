import { describe, expect, it } from 'vitest';
import { resolveSoilMoistureLevel, SOIL_MOISTURE_COPY } from './irrigationSoilMoisture';

describe('resolveSoilMoistureLevel', () => {
  it('reads no sensor as none, never as a level', () => {
    expect(resolveSoilMoistureLevel(null)).toBe('none');
    expect(resolveSoilMoistureLevel(Number.NaN)).toBe('none');
  });

  it('splits the reading at 35 and 70 percent', () => {
    expect(resolveSoilMoistureLevel(0)).toBe('dry');
    expect(resolveSoilMoistureLevel(34.9)).toBe('dry');
    expect(resolveSoilMoistureLevel(35)).toBe('ideal');
    expect(resolveSoilMoistureLevel(70)).toBe('ideal');
    expect(resolveSoilMoistureLevel(70.1)).toBe('wet');
  });

  it('gives each level its own heading, so a dry reading is never called optimal', () => {
    expect(SOIL_MOISTURE_COPY.dry.headingKey).not.toBe(SOIL_MOISTURE_COPY.ideal.headingKey);
    expect(SOIL_MOISTURE_COPY.wet.headingKey).not.toBe(SOIL_MOISTURE_COPY.ideal.headingKey);
    expect(new Set(Object.values(SOIL_MOISTURE_COPY).map((copy) => copy.headingKey)).size).toBe(4);
  });
});
