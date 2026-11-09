// The grid breakpoint of the window's current width, kept up to date as the
// window is resized. The Rooms page lays out its sections from it.
import React from 'react';
import type { GridEngineBreakpoint } from '../../components/dashboard/dashboardBreakpointConfig';
import { resolveGridBreakpointFromWidth } from './roomsLayoutModel';

export function useGridEngineBreakpoint() {
  const [breakpoint, setBreakpoint] = React.useState<GridEngineBreakpoint>(() => {
    if (typeof window === 'undefined') {
      return 'xl';
    }
    return resolveGridBreakpointFromWidth(window.innerWidth);
  });

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleResize = () => {
      setBreakpoint(resolveGridBreakpointFromWidth(window.innerWidth));
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return breakpoint;
}
