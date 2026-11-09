/**
 * The Consumption page's addresses: telling an old per-utility detail address
 * apart from the overview, and the overview address it is sent back to.
 */

/**
 * The four per-utility detail routes were built around solar, grid, water and
 * gas series this home has none of. They are gone, so an old bookmark is sent
 * back to the overview instead of rendering a chromeless empty page.
 */
export function isConsumptionDetailHref(href: string) {
  try {
    const parsed = new URL(href, 'http://dashboard.local');
    const pathSegments = parsed.pathname.toLowerCase().split('/').filter(Boolean);
    const consumiIndex = pathSegments.indexOf('consumi');
    return consumiIndex >= 0 && pathSegments.length > consumiIndex + 1;
  } catch {
    return false;
  }
}

export function resolveOverviewRoute(href: string) {
  try {
    const parsed = new URL(href, 'http://dashboard.local');
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const consumiIndex = pathSegments.findIndex((segment) => segment.toLowerCase() === 'consumi');
    if (consumiIndex >= 0) {
      return `/${pathSegments.slice(0, consumiIndex + 1).join('/')}`;
    }
  } catch {
    return '/consumi';
  }
  return '/consumi';
}
