import { useEffect, useMemo, useState } from 'react';
import type { HaEntityStateMap } from '../../types/ha';
import { MOON_SENSOR_IDS, moonOver, roundedPhase, type MoonView } from './moonPhase';

// How often the moon is looked at again; what is drawn changes far less often.
const CHECK_MS = 30 * 60_000;

/**
 * The moon over the home now, for the weather scene: its phase rounded to the
 * steps the scene is drawn again at, so whoever asks redraws only when the
 * moon has changed to the eye (a few times a day), not on every check.
 */
export function useMoon(states: HaEntityStateMap): MoonView {
  const sensor = MOON_SENSOR_IDS.map((entityId) => states[entityId]?.state).find(Boolean);
  const latitude = states['zone.home']?.rawAttributes?.latitude;
  const look = () => {
    const sensorStates: HaEntityStateMap = {};
    for (const entityId of MOON_SENSOR_IDS) if (states[entityId]) sensorStates[entityId] = states[entityId];
    if (states['zone.home']) sensorStates['zone.home'] = states['zone.home'];
    const moon = moonOver(sensorStates, Date.now());
    return `${roundedPhase(moon.phase)}|${moon.south ? 1 : 0}`;
  };
  const [key, setKey] = useState(look);
  useEffect(() => {
    setKey(look());
    const timer = setInterval(() => setKey(look()), CHECK_MS);
    return () => clearInterval(timer);
    // Looked at again when the sensor or the home's place changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sensor, latitude]);
  return useMemo(() => {
    const [phase, south] = key.split('|');
    return { phase: Number(phase), south: south === '1' };
  }, [key]);
}
