import { useState } from 'react';
import { tvMonogram, type TvChannel } from './tvModel';

/**
 * A channel's logo from the provider's CDN, on a small black screen: many of
 * them are drawn light for the provider's dark TV app. A monogram stands in
 * when there is no logo or it does not load (away from the CDN, or blocked).
 */
export function TvChannelLogo({ channel }: { channel: TvChannel }) {
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  if (channel.logo && failedLogo !== channel.logo) {
    return (
      <span className="cx-tv-logo" aria-hidden="true">
        <img
          src={channel.logo}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedLogo(channel.logo)}
        />
      </span>
    );
  }
  return (
    <span className="cx-tv-logo cx-tv-logo--monogram" aria-hidden="true">
      {tvMonogram(channel.name)}
    </span>
  );
}
