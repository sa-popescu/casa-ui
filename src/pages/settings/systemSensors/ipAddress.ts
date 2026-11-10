// Tells an IP address from other text, and a private IPv4 address from a
// public one.

export const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function looksLikeIpAddress(value: string): boolean {
  if (IPV4_PATTERN.test(value)) {
    return true;
  }
  // IPv6: hex groups and colons only, at least two colons.
  return /^[0-9a-f:]+$/i.test(value) && (value.match(/:/g) ?? []).length >= 2;
}

/** RFC 1918, loopback, link-local and carrier-grade NAT ranges. */
export function isPrivateIpv4(value: string): boolean {
  const match = IPV4_PATTERN.exec(value.trim());
  if (!match) {
    return false;
  }
  const [a, b] = [Number(match[1]), Number(match[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
