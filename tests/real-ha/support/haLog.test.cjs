// node --test tests/real-ha/support/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { casaUiProblems, errorCountsByLogger, parseHaLog } = require('./haLog.cjs');

const LOG = [
  's6-rc: info: service legacy-services successfully started',
  '2026-09-30 10:00:00.100 INFO (MainThread) [homeassistant.setup] Setting up casaui',
  '2026-09-30 10:00:00.200 WARNING (SyncWorker_0) [homeassistant.loader] We found a custom integration casaui which has not been tested by Home Assistant. This component might cause stability problems',
  '2026-09-30 10:00:01.000 ERROR (MainThread) [custom_components.casaui.radio] The relay failed',
  'Traceback (most recent call last):',
  '  File "/config/custom_components/casaui/radio.py", line 10, in relay',
  'ValueError: boom',
  '2026-09-30 10:00:02.000 ERROR (MainThread) [homeassistant.config_entries] Error setting up entry Casa UI for casaui',
  '2026-09-30 10:00:03.000 ERROR (MainThread) [homeassistant.components.met] Could not reach api.met.no',
  '2026-09-30 10:00:04.000 ERROR (MainThread) [homeassistant.core] Error doing job: Task exception was never retrieved',
  'Traceback (most recent call last):',
  '  File "/config/custom_components/casaui/tv.py", line 3, in answer',
  'KeyError: tv_relay',
  '2026-09-30 10:00:05.000 WARNING (MainThread) [homeassistant.util.loop] Detected blocking call to open inside the event loop by custom integration \'casaui\'',
  '2026-09-30 10:00:06.000 ERROR (MainThread) [aiohttp.server] Error handling request to /casaui_static/index.html',
  '2026-09-30 10:00:07.000 ERROR (MainThread) [homeassistant.components.http] Error on /api/casaui_other',
].join('\n');

test('entries collect their traceback lines and skip what comes before the first one', () => {
  const entries = parseHaLog(LOG);
  assert.equal(entries.length, 9);
  assert.equal(entries[0].logger, 'homeassistant.setup');
  assert.equal(entries[2].level, 'ERROR');
  assert.equal(entries[2].logger, 'custom_components.casaui.radio');
  assert.equal(entries[2].lines.length, 4);
  assert.equal(entries[2].message, 'The relay failed');
});

test('errors from Casa UI or about it fail; other integrations and the untested-integration notice do not', () => {
  const { errors, warnings } = casaUiProblems(parseHaLog(LOG));
  assert.deepEqual(
    errors.map((entry) => entry.logger),
    ['custom_components.casaui.radio', 'homeassistant.config_entries', 'homeassistant.core', 'aiohttp.server'],
  );
  assert.deepEqual(
    warnings.map((entry) => entry.logger),
    ['homeassistant.util.loop'],
  );
});

test('casaui inside a longer word is not Casa UI', () => {
  const { errors } = casaUiProblems(parseHaLog('2026-09-30 10:00:00.000 ERROR (MainThread) [x.y] casauinet failed'));
  assert.equal(errors.length, 0);
});

test('Windows line endings and a log with no entry', () => {
  assert.equal(parseHaLog(LOG.replace(/\n/g, '\r\n')).length, 9);
  assert.deepEqual(parseHaLog('s6-rc: info: nothing yet\n'), []);
});

test('error counts per logger, most first', () => {
  const counts = errorCountsByLogger(parseHaLog(LOG));
  assert.equal(counts.length, 6);
  assert.ok(counts.every(([, count]) => count === 1));
});

test('docker logs keep terminal colours; entries are still found', () => {
  const coloured = '\u001b[31m2026-09-30 11:50:30.291 ERROR (MainThread) [custom_components.casaui.tv] relay failed\u001b[0m';
  const [entry] = parseHaLog(coloured);
  assert.equal(entry.level, 'ERROR');
  assert.equal(entry.logger, 'custom_components.casaui.tv');
  assert.equal(casaUiProblems([entry]).errors.length, 1);
});
