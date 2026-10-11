import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { LAST_PAGE_BEAT_MS, pageToResume, readLastPage, saveLastPage, standaloneToResume } from '../navigation/lastPage';
import { buildStandaloneLocation, readEntryStandaloneRoute, readStandaloneRoute } from '../navigation/standaloneRoutes';

const START_PAGE = '/home';

type ResumeLastPageOptions = {
  // The board's page, as a Casa UI route.
  page: string;
  onNavigate: (route: string) => void;
  // A wall tablet comes back to its page however long it was away.
  always: boolean;
};

/**
 * Brings back the page this device showed before a reload (see lastPage.ts)
 * and keeps saving the one it shows now. Only a start on Home is replaced: a
 * link that opened something else wins.
 */
export function useResumeLastPage({ page, onNavigate, always }: ResumeLastPageOptions) {
  const navigate = useNavigate();
  const location = useLocation();
  const standalone = readStandaloneRoute(location.search);
  const startRef = useRef({ page, standalone, always, onNavigate, navigate });

  // Once, before the effect below saves over what was kept.
  useEffect(() => {
    const start = startRef.current;
    const saved = pageToResume(readLastPage(), Date.now(), start.always);
    if (!saved) return;
    if (start.page === START_PAGE && saved.page !== START_PAGE) start.onNavigate(saved.page);
    const view = standaloneToResume(saved, start.standalone, readEntryStandaloneRoute());
    if (view) start.navigate(buildStandaloneLocation(view), { replace: true });
  }, []);

  useEffect(() => {
    const save = () => saveLastPage(page, standalone, Date.now());
    save();
    const timer = window.setInterval(save, LAST_PAGE_BEAT_MS);
    return () => window.clearInterval(timer);
  }, [page, standalone]);
}
