// The addresses under which Home Assistant serves Casa UI.
//
// STATIC_URL_PATH is where the integration serves the built files, and what
// the panel's frame loads. It repeats STATIC_URL_PATH in
// custom_components/casaui/const.py; panelDistributionContract.test.ts keeps
// the two equal.
export const STATIC_URL_PATH = '/casaui_static';

// Where Casa UI runs as an installed app of its own, with its own sign-in
// (src/standalone). The integration serves the same build here.
export const APP_URL_PATH = '/casaui_app';
