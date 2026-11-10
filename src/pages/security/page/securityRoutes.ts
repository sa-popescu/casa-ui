/**
 * The Security page's three addresses (the overview, all cameras, all
 * sensors) and how a path, a hash or a `view` parameter is read as one of them.
 */

export const SECURITY_OVERVIEW_PATH = '/security';
export const SECURITY_CAMERAS_PATH = '/security/cameras';
export const SECURITY_SENSORS_PATH = '/security/sensors';

export function isSecurityCamerasNavigationTarget(path: string | null | undefined): boolean {
  const target = `${path ?? ''}`.trim();
  if (!target) return false;

  try {
    const parsed = new URL(target, 'http://dashboard.local');
    const pathname = parsed.pathname.toLowerCase();
    const hash = parsed.hash.toLowerCase();
    const view = (parsed.searchParams.get('view') ?? '').trim().toLowerCase();
    const pathSegments = pathname.split('/').filter(Boolean);
    const hashNormalized = hash.replace(/^#/, '').replace(/^\//, '');
    const hashSegments = hashNormalized.split('/').filter(Boolean);
    const isPathMatch =
      pathSegments.includes('security') && (pathSegments.includes('cameras') || pathSegments.includes('telecamere'));
    const isHashMatch =
      hashSegments.includes('security') &&
      (hashSegments.includes('cameras') || hashSegments.includes('telecamere'));
    return (
      isPathMatch ||
      hash === '#security/cameras' ||
      hash === '#security/telecamere' ||
      isHashMatch ||
      view === 'security-cameras' ||
      view === 'security-telecamere'
    );
  } catch {
    return false;
  }
}

export function resolveSecurityCamerasFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return isSecurityCamerasNavigationTarget(window.location.href);
}

export function isSecuritySensorsNavigationTarget(path: string | null | undefined): boolean {
  const target = `${path ?? ''}`.trim();
  if (!target) return false;

  try {
    const parsed = new URL(target, 'http://dashboard.local');
    const pathname = parsed.pathname.toLowerCase();
    const hash = parsed.hash.toLowerCase();
    const view = (parsed.searchParams.get('view') ?? '').trim().toLowerCase();
    const pathSegments = pathname.split('/').filter(Boolean);
    const hashSegments = hash.replace(/^#/, '').replace(/^\//, '').split('/').filter(Boolean);
    const containsSensors = (segments: string[]) => segments.includes('sensors') || segments.includes('sensori');
    return (
      (pathSegments.includes('security') && containsSensors(pathSegments)) ||
      (hashSegments.includes('security') && containsSensors(hashSegments)) ||
      hash === '#security/sensors' ||
      hash === '#security/sensori' ||
      view === 'security-sensors' ||
      view === 'security-sensori'
    );
  } catch {
    return false;
  }
}

export function resolveSecuritySensorsFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return isSecuritySensorsNavigationTarget(window.location.href);
}
