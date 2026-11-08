/**
 * Loads the Home page. The entry starts this together with the shell
 * (components/onboarding/ExperienceGate.tsx), so the first screen does not
 * wait for one download after the other; the shell renders it lazily
 * (mainboard/storeViews.tsx). The browser keeps one copy of the module, so
 * the two calls share a single download.
 */
export const loadCompactHome = () => import('./CompactHome');
