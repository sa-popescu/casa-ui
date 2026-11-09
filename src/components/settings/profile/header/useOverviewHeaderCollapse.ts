// The overview header's collapse as the page scrolls: the scroll container's
// ref and the progress the header draws from. Outside the overview, or while
// the page is closed, the progress stays at zero.

import { useEffect, useRef, useState } from 'react';
import type { ProfileView } from '../profileViewModel';
import { collapseProgressForScroll, settleCollapseProgress } from './overviewHeaderCollapseModel';

export function useOverviewHeaderCollapse(isOpen: boolean, view: ProfileView) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [overviewHeaderCollapseProgress, setOverviewHeaderCollapseProgress] = useState(0);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!isOpen || view !== 'overview' || !container) {
      setOverviewHeaderCollapseProgress(0);
      return;
    }

    const updateCollapseProgress = () => {
      const nextProgress = collapseProgressForScroll(container.scrollTop);
      setOverviewHeaderCollapseProgress((current) => settleCollapseProgress(current, nextProgress));
    };

    updateCollapseProgress();
    container.addEventListener('scroll', updateCollapseProgress, { passive: true });
    return () => container.removeEventListener('scroll', updateCollapseProgress);
  }, [isOpen, view]);

  return { scrollContainerRef, collapseProgress: overviewHeaderCollapseProgress };
}
