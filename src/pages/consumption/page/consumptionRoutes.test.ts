// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { isConsumptionDetailHref, resolveOverviewRoute } from './consumptionRoutes';

/**
 * The old per-utility detail addresses are recognised wherever the panel is
 * mounted, and sent back to the overview under the same prefix.
 */
describe('consumption addresses', () => {
  it('tells an old detail address from the overview', () => {
    expect(isConsumptionDetailHref('http://ha.local:8123/casa-ui/consumi/energia')).toBe(true);
    expect(isConsumptionDetailHref('/Consumi/gas?period=month')).toBe(true);
    expect(isConsumptionDetailHref('/casa-ui/consumi')).toBe(false);
    expect(isConsumptionDetailHref('/casa-ui/consumi/')).toBe(false);
    expect(isConsumptionDetailHref('/casa-ui/rooms/kitchen')).toBe(false);
  });

  it('keeps the prefix and the spelling of the overview segment', () => {
    expect(resolveOverviewRoute('http://ha.local:8123/casa-ui/consumi/energia')).toBe('/casa-ui/consumi');
    expect(resolveOverviewRoute('/Consumi/gas')).toBe('/Consumi');
  });

  it('falls back to the plain overview address', () => {
    expect(resolveOverviewRoute('/casa-ui/rooms/kitchen')).toBe('/consumi');
  });
});
