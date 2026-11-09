/**
 * The player card's cover: the artwork Home Assistant reported, or the shape
 * of the device when it reported none.
 */
import React from 'react';
import { MonitorSpeaker, Radio, Speaker, Tv, type LucideIcon } from 'lucide-react';
import { largeMusicCover } from '../../../compact/music/musicModel';
import { isMusicAssistantCover, useMusicCover } from '../../../compact/music/useMusicCover';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

/**
 * A glyph for the kind of box this is. It stands where artwork would be when
 * none was reported, and it is deliberately not artwork: it says the shape of
 * the device, and the caption next to it says the picture is missing.
 */
function resolveDeviceIcon(deviceClass: string | undefined): LucideIcon {
  if (deviceClass === 'tv') return Tv;
  if (deviceClass === 'speaker') return Speaker;
  if (deviceClass === 'receiver') return Radio;
  return MonitorSpeaker;
}

export function MediaArtwork({
  group,
  size,
}: {
  group: MediaSurfaceGroup;
  size: 'hero' | 'compact';
}) {
  const { t } = useI18n();
  const { metadata } = group.primary;
  // The cover is what the page is about, as large as leaves the controls on
  // the first screen: a player whose play button needs a scroll is no player.
  const sizeClass = size === 'hero' ? 'aspect-square w-[min(100%,20rem,30vh)]' : 'h-16 w-16';
  const DeviceIcon = resolveDeviceIcon(metadata.deviceClass);
  // Music Assistant's covers sit on its own local address, which a page
  // opened over https cannot load: they come through the integration's relay.
  const relayedPlayer = isMusicAssistantCover(metadata.imageUrl) ? group.primary.entityId : null;
  const relayedCover = useMusicCover(relayedPlayer, metadata.title);
  // In large, the relay's large cover: the small one is made for a list.
  const imageUrl = relayedPlayer ? (size === 'hero' ? largeMusicCover(relayedCover) : relayedCover) : metadata.imageUrl;
  // A cover that does not load gives way to the icon, not to its alt text.
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);

  if (imageUrl && failedUrl !== imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={t('media.card.artworkAlt', { title: metadata.title ?? group.name })}
        loading="lazy"
        className={cn('media-artwork shrink-0 object-cover', sizeClass)}
        onError={() => setFailedUrl(imageUrl)}
      />
    );
  }

  return (
    <div
      className={cn(
        'media-artwork flex shrink-0 flex-col items-center justify-center gap-2 text-[color:var(--ui-text-tertiary)]',
        sizeClass,
      )}
    >
      <DeviceIcon size={size === 'hero' ? 56 : 20} strokeWidth={size === 'hero' ? 1.4 : 1.6} />
      {/* Said while something plays; a player at rest has no cover to miss. */}
      {size === 'hero' && group.isActive ? (
        <span className="px-3 text-center text-[10px] font-medium leading-tight">
          {t('media.card.artworkMissing')}
        </span>
      ) : null}
    </div>
  );
}
