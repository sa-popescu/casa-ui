// Where provision.cjs leaves what the specs need, and how they read it back.
//
//   setup.json  the test home: Home Assistant's URL and version, the rooms
//               and the light to switch. No secret.
//   auth.json   the owner's refresh token and a long-lived access token,
//               written with mode 0600. Secret, but only for the throwaway
//               Home Assistant of one CI job.
//
// The directory is CASAUI_E2E_STATE_DIR, else casaui-real-ha in the system
// temporary directory: outside the repository, so no artifact upload or
// commit can pick the tokens up. In CI it is $RUNNER_TEMP/casaui-real-ha.

const { mkdirSync, readFileSync, writeFileSync, chmodSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_HA_URL = 'http://localhost:8123';

function haBaseUrl() {
  return process.env.CASAUI_E2E_HA_URL || DEFAULT_HA_URL;
}

function stateDirectory() {
  return process.env.CASAUI_E2E_STATE_DIR || path.join(os.tmpdir(), 'casaui-real-ha');
}

function writeState({ setup, auth }) {
  const directory = stateDirectory();
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'setup.json'), `${JSON.stringify(setup, null, 2)}\n`);
  const authPath = path.join(directory, 'auth.json');
  writeFileSync(authPath, `${JSON.stringify(auth, null, 2)}\n`, { mode: 0o600 });
  // writeFileSync only applies the mode to a new file.
  chmodSync(authPath, 0o600);
  return directory;
}

function readStateFile(name) {
  const file = path.join(stateDirectory(), name);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(
      `${file} could not be read (${error.message}). Start Home Assistant and run ` +
        '`node tests/real-ha/provision.cjs` first, with the same CASAUI_E2E_STATE_DIR.',
    );
  }
}

module.exports = {
  DEFAULT_HA_URL,
  haBaseUrl,
  stateDirectory,
  writeState,
  readSetup: () => readStateFile('setup.json'),
  readAuth: () => readStateFile('auth.json'),
};
