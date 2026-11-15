import { useState } from 'react';
import type { WallTabletBackdrop } from '../../services/wallTabletSettings';
import type { WeatherSceneSpec } from '../weatherScene/sceneModel';
import { WeatherScene, type WeatherSceneMode } from '../weatherScene/WeatherScene';

// The photo of the day, as the integration serves it (wallpaper.py). Asked
// again a few times a day, so the new one arrives without a reload.
const PHOTO_PATH = '/api/casaui/wallpaper/daily.jpg';
const PHOTO_REFRESH_MS = 6 * 3600_000;

/**
 * Which picture the screensaver lies on, and whether it is there yet: the
 * photo of the day once it has loaded (until then, or where it cannot, the
 * screensaver is as plain as before), or the weather at once.
 */
export function useScreensaverPicture(backdrop: WallTabletBackdrop, now: number, scene: WeatherSceneSpec | null) {
  const photoUrl = backdrop === 'photo' ? `${PHOTO_PATH}?t=${Math.floor(now / PHOTO_REFRESH_MS)}` : null;
  const [loadedPhotoUrl, setLoadedPhotoUrl] = useState<string | null>(null);
  const shownScene = backdrop === 'weather' ? scene : null;
  return {
    photoUrl,
    scene: shownScene,
    hasPicture: (photoUrl !== null && loadedPhotoUrl === photoUrl) || shownScene !== null,
    onPhotoLoaded: setLoadedPhotoUrl,
  };
}

/** The photo of the day or the weather, behind everything the screensaver shows. */
export function ScreensaverBackdrop({
  photoUrl,
  scene,
  sceneMode,
  glass,
  paused,
  onPhotoLoaded,
}: {
  photoUrl: string | null;
  scene: WeatherSceneSpec | null;
  sceneMode: WeatherSceneMode;
  glass: boolean;
  paused: boolean;
  onPhotoLoaded: (url: string | null) => void;
}) {
  if (!photoUrl && !scene) return null;
  return (
    <div className="cx-screensaver__backdrop" aria-hidden="true">
      {photoUrl ? (
        <img
          key={photoUrl}
          className="cx-screensaver__photo"
          src={photoUrl}
          alt=""
          draggable={false}
          data-testid="wall-tablet-screensaver-photo"
          onLoad={() => onPhotoLoaded(photoUrl)}
          onError={() => onPhotoLoaded(null)}
        />
      ) : null}
      {scene ? <WeatherScene spec={scene} mode={sceneMode} glass={glass} paused={paused} /> : null}
    </div>
  );
}
