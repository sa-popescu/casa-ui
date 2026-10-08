// The addresses under which Home Assistant serves Casa UI.
//
// STATIC_URL_PATH is where the integration serves the built files, and what
// the panel's frame loads. It repeats STATIC_URL_PATH in
// custom_components/casaui/const.py; panelDistributionContract.test.ts keeps
// the two equal.
export const STATIC_URL_PATH = '/casaui_static';

// Where Casa UI runs as a page of its own. Nothing answers here yet: the
// integration gains the route together with the page's sign-in.
export const APP_URL_PATH = '/casaui_app';
