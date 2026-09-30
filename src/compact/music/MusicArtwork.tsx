import { useState } from 'react';
import { musicMonogram, musicTone, type MusicKind } from './musicModel';

type MusicArtworkProps = {
  name: string;
  image: string | null;
  kind?: MusicKind | null;
  className?: string;
};

/**
 * An item's cover, as Home Assistant serves it (a path on its own origin), or
 * a monogram in one of the tile tones when there is none or it does not load.
 * Artists are round, everything else square with the tile radius.
 */
export function MusicArtwork({ name, image, kind, className }: MusicArtworkProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const classes = ['cx-music-art', className].filter(Boolean).join(' ');
  if (image && failed !== image) {
    return (
      <span className={classes} data-kind={kind ?? undefined} aria-hidden="true">
        <img src={image} alt="" loading="lazy" decoding="async" onError={() => setFailed(image)} />
      </span>
    );
  }
  return (
    <span
      className={`${classes} cx-music-art--monogram cx-tone`}
      data-kind={kind ?? undefined}
      data-tone={musicTone(name)}
      aria-hidden="true"
    >
      {musicMonogram(name)}
    </span>
  );
}
