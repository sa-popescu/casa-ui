/**
 * The Media page's model of the house's players, rebuilt when Home Assistant
 * reports, and every second while something plays so positions advance.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { buildMediaSurfaceModel, type MediaSurfaceInput } from '../surface/mediaSurfaceModel';
import { hasMediaPlayback } from './mediaPageModel';

export function useMediaSurfaceModel({
  states,
  entityRegistry,
  deviceRegistry,
  areas,
}: Omit<MediaSurfaceInput, 'nowMs' | 'locale'>) {
  const { locale } = useI18n();
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  // Positions only advance while something is actually playing, so the clock
  // runs only then and stops the page repainting an idle house every second.
  const hasPlayback = React.useMemo(() => hasMediaPlayback(states), [states]);

  React.useEffect(() => {
    if (!hasPlayback) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasPlayback]);

  return React.useMemo(
    () =>
      buildMediaSurfaceModel({
        states,
        entityRegistry,
        deviceRegistry,
        areas,
        nowMs,
        locale,
      }),
    [areas, deviceRegistry, entityRegistry, states, locale, nowMs],
  );
}
