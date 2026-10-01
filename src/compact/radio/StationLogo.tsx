import { useState } from 'react';
import { stationMonogram, stationTone, type RadioStation } from './radioModel';

/**
 * A station's logo, as Home Assistant prepared it (a small inline image), or
 * a monogram in one of the tile tones when the station has none: a row of
 * identical radio icons told stations apart by their names only.
 */
export function StationLogo({ station }: { station: RadioStation }) {
  const [failed, setFailed] = useState(false);
  if (station.logo && !failed) {
    return (
      <span className="cx-station__logo cx-station__logo--image" aria-hidden="true">
        <img src={station.logo} alt="" onError={() => setFailed(true)} />
      </span>
    );
  }
  return (
    <span className="cx-station__logo cx-station__logo--monogram cx-tone" data-tone={stationTone(station)} aria-hidden="true">
      {stationMonogram(station)}
    </span>
  );
}
