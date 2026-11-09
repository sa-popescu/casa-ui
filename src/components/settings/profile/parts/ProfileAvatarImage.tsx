// What fills a Profile avatar circle: the person's picture, or their initials
// when there is no picture or it failed to load. The circle is the caller's.

import type { ProfileAvatar } from '../profileIdentityModel';

export function ProfileAvatarImage({
  avatar,
  alt,
  initials,
}: {
  avatar: ProfileAvatar;
  alt: string;
  initials: string;
}) {
  return avatar.url && !avatar.failed ? (
    <img src={avatar.url} alt={alt} className="h-full w-full object-cover" onError={avatar.onError} />
  ) : (
    initials
  );
}
