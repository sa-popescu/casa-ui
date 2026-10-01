#!/usr/bin/env node
// Turns a Home Assistant that has just started on an empty /config (holding
// tests/real-ha/ha-config/configuration.yaml and the staged integration) into
// the test home of the real Home Assistant suite:
//
//   1. waits for the HTTP API;
//   2. completes onboarding through its REST API: the owner (language ro),
//      then the core config, analytics and integration steps;
//   3. creates a long-lived access token over the websocket;
//   4. checks that the server language is Romanian (configuration.yaml);
//   5. adds the Casa UI config entry through the config flow API and waits
//      for it to load;
//   6. waits for the demo entities and puts some demo devices into three
//      rooms, so Casa UI has a Home to generate;
//   7. writes setup.json and auth.json (see support/stateFiles.cjs).
//
//   CASAUI_E2E_HA_URL=http://localhost:8123 node tests/real-ha/provision.cjs
//
// Nothing secret is printed. In GitHub Actions the password and the tokens
// are masked too, in case a later step ever echoes one.

const { randomBytes } = require('node:crypto');
const { appendFileSync } = require('node:fs');
const {
  connectWebSocket,
  exchangeAuthorizationCode,
  frontendClientId,
  haJson,
  haOrigin,
  haRequest,
  waitFor,
} = require('./support/haApi.cjs');
const { ROOMS, areaAssignments, matchRoomAreas, planDemoRooms, withAreaNames } = require('./support/demoPlan.cjs');
const { haBaseUrl, writeState } = require('./support/stateFiles.cjs');

const IN_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
const EXPECTED_LANGUAGE = 'ro';
const OWNER = { name: 'Casa E2E', username: 'casa-e2e' };
// A cold container on a CI runner takes a minute or two to answer.
const START_TIMEOUT_MS = Number(process.env.CASAUI_E2E_START_TIMEOUT_MS || 300_000);
const ENTRY_STATES_STILL_STARTING = new Set(['not_loaded', 'setup_in_progress']);

function mask(value) {
  if (IN_ACTIONS && value) console.log(`::add-mask::${value}`);
}

function section(title) {
  console.log(`\n== ${title}`);
}

async function waitForHomeAssistant(baseUrl) {
  section(`Waiting for Home Assistant at ${baseUrl}`);
  const started = Date.now();
  const steps = await waitFor(
    async () => {
      const answer = await haRequest(baseUrl, '/api/onboarding', { timeoutMs: 5000 });
      return answer.ok && Array.isArray(answer.body) ? answer.body : null;
    },
    {
      timeoutMs: START_TIMEOUT_MS,
      intervalMs: 2000,
      describe: () => `Home Assistant did not answer ${baseUrl}/api/onboarding within ${START_TIMEOUT_MS / 1000} s`,
    },
  );
  console.log(`Answered after ${Math.round((Date.now() - started) / 1000)} s.`);
  return steps;
}

async function completeOnboarding(baseUrl, clientId, steps) {
  console.log(`Onboarding steps: ${steps.map((step) => `${step.step} ${step.done ? 'done' : 'open'}`).join(', ')}`);
  if (steps.find((step) => step.step === 'user')?.done) {
    throw new Error('This Home Assistant already has an owner. The suite needs a fresh, empty /config.');
  }

  section('Onboarding: the owner');
  const password = randomBytes(24).toString('base64url');
  mask(password);
  const { auth_code: userCode } = await haJson(baseUrl, '/api/onboarding/users', {
    method: 'POST',
    // The language names the default areas; the server language is set in
    // configuration.yaml.
    json: { client_id: clientId, name: OWNER.name, username: OWNER.username, password, language: EXPECTED_LANGUAGE },
  });
  const tokens = await exchangeAuthorizationCode(baseUrl, userCode, clientId);
  mask(tokens.access_token);
  mask(tokens.refresh_token);

  // The same order as Home Assistant's own onboarding screens.
  const remaining = [
    ['core_config', '/api/onboarding/core_config', {}],
    ['analytics', '/api/onboarding/analytics', {}],
    ['integration', '/api/onboarding/integration', { client_id: clientId, redirect_uri: `${haOrigin(baseUrl)}/?auth_callback=1` }],
  ];
  for (const [name, path, body] of remaining) {
    if (steps.find((step) => step.step === name)?.done) continue;
    section(`Onboarding: ${name}`);
    await haJson(baseUrl, path, { method: 'POST', token: tokens.access_token, json: body });
  }

  const after = await haJson(baseUrl, '/api/onboarding');
  const open = after.filter((step) => !step.done).map((step) => step.step);
  if (open.length > 0) {
    throw new Error(`Onboarding steps still open: ${open.join(', ')}. Home Assistant would keep redirecting to the onboarding page.`);
  }
  console.log('Onboarding complete.');
  return { password, tokens };
}

async function addCasaUiEntry(baseUrl, token) {
  section('Adding the Casa UI config entry');
  const existing = await haJson(baseUrl, '/api/config/config_entries/entry?domain=casaui', { token });
  if (existing.length === 0) {
    const flow = await haJson(baseUrl, '/api/config/config_entries/flow', {
      method: 'POST',
      token,
      json: { handler: 'casaui', show_advanced_options: false },
    });
    // The flow shows an empty form first (config_flow.py), then creates the entry.
    const result =
      flow.type === 'form'
        ? await haJson(baseUrl, `/api/config/config_entries/flow/${encodeURIComponent(flow.flow_id)}`, {
            method: 'POST',
            token,
            json: {},
          })
        : flow;
    if (result.type !== 'create_entry') {
      throw new Error(
        `The Casa UI config flow ended with "${result.type}" (${result.reason ?? result.step_id ?? 'no reason'}) instead of creating the entry.`,
      );
    }
  }

  const entry = await waitFor(
    async () => {
      const entries = await haJson(baseUrl, '/api/config/config_entries/entry?domain=casaui', { token });
      const candidate = entries[0];
      return candidate && !ENTRY_STATES_STILL_STARTING.has(candidate.state) ? candidate : null;
    },
    { timeoutMs: 60_000, describe: () => 'The Casa UI config entry did not finish setting up within 60 s' },
  );
  if (entry.state !== 'loaded') {
    throw new Error(
      `The Casa UI config entry is "${entry.state}"${entry.reason ? `: ${entry.reason}` : ''}. The Home Assistant log says why.`,
    );
  }
  console.log(`Casa UI is loaded (entry ${entry.entry_id}).`);
  return entry;
}

/**
 * Waits until the demo entities stop appearing (two polls with the same
 * count) and a room plan can be made from them. Entities the demo creates
 * without a unique id (its media players, for one) are not in the registry,
 * cannot be given a room, and are simply not picked.
 */
async function planRoomsFromDemo(baseUrl, token, socket) {
  section('Waiting for the demo entities');
  let previousCount = -1;
  const { plan, demoCount, stateCount } = await waitFor(
    async () => {
      const entityRegistry = await socket.call({ type: 'config/entity_registry/list' });
      const stateList = await haJson(baseUrl, '/api/states', { token });
      const states = Object.fromEntries(stateList.map((state) => [state.entity_id, state.state]));
      const demoCount = entityRegistry.filter((entry) => entry.platform === 'demo' && states[entry.entity_id] !== undefined).length;
      const settled = demoCount > 0 && demoCount === previousCount;
      previousCount = demoCount;
      // Throws while the demo lacks something a room needs; waitFor retries
      // and reports that reason if it never comes.
      return settled ? { plan: planDemoRooms({ entityRegistry, states }), demoCount, stateCount: stateList.length } : null;
    },
    {
      timeoutMs: 120_000,
      intervalMs: 3000,
      describe: () => 'The demo integration did not register what the test rooms need within 120 s',
    },
  );
  console.log(`${demoCount} demo entities in the registry, ${stateCount} states.`);
  return plan;
}

/** Creates the rooms that onboarding did not, moves the devices, answers the plan with Home Assistant's area names. */
async function arrangeRooms(socket, plan) {
  section('Putting demo devices into rooms');
  const areas = await socket.call({ type: 'config/area_registry/list' });
  const roomNames = Object.values(ROOMS);
  const areaIds = matchRoomAreas(areas, roomNames);
  const areaNames = new Map();
  for (const name of roomNames) {
    const existing = areas.find((area) => area.area_id === areaIds.get(name));
    if (existing) {
      areaNames.set(name, existing.name);
      console.log(`${name}: the area "${existing.name}" onboarding created`);
      continue;
    }
    const area = await socket.call({ type: 'config/area_registry/create', name });
    areaIds.set(name, area.area_id);
    areaNames.set(name, area.name);
    console.log(`${name}: created`);
  }
  for (const update of areaAssignments(plan, areaIds)) {
    await socket.call(update);
  }
  // Home titles a room with the area's name as Home Assistant keeps it.
  const arranged = withAreaNames(plan, areaNames);
  for (const room of arranged.rooms) {
    console.log(`${room.name} (at least ${room.minTiles} tile(s)): ${room.entities.map((entity) => `${entity.entityId} [${entity.state}]`).join(', ')}`);
  }
  console.log(`The specs switch ${arranged.toggle.entityId} (${arranged.toggle.initialState}) in ${arranged.toggle.roomName}.`);
  return arranged;
}

/** The test home on the run's summary page, when running in GitHub Actions. */
function writeJobSummary({ haVersion, config, plan }) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const lines = [
    '### The test home',
    '',
    `Home Assistant ${haVersion}, server language \`${config.language}\`, Casa UI entry loaded.`,
    '',
    '| Room | Demo entities | Tiles at least |',
    '| --- | --- | --- |',
    ...plan.rooms.map((room) => `| ${room.name} | ${room.entities.map((entity) => `\`${entity.entityId}\``).join(', ')} | ${room.minTiles} |`),
    '',
    `The specs switch \`${plan.toggle.entityId}\` (${plan.toggle.initialState} at the start).`,
    '',
  ];
  try {
    appendFileSync(summaryPath, `${lines.join('\n')}\n`);
  } catch (error) {
    console.warn(`The job summary could not be written: ${error.message}`);
  }
}

async function main() {
  const baseUrl = haOrigin(haBaseUrl());
  const clientId = frontendClientId(baseUrl);

  const steps = await waitForHomeAssistant(baseUrl);
  const { password, tokens } = await completeOnboarding(baseUrl, clientId, steps);

  section('Long-lived access token');
  const socket = await connectWebSocket(baseUrl, tokens.access_token);
  try {
    console.log(`Connected to Home Assistant ${socket.haVersion}.`);
    const longLivedToken = await socket.call({
      type: 'auth/long_lived_access_token',
      client_name: `Casa UI e2e ${new Date().toISOString()}`,
      lifespan: 1,
    });
    mask(longLivedToken);
    console.log('Created (valid one day, for this Home Assistant only).');

    section('Server configuration');
    const config = await haJson(baseUrl, '/api/config', { token: longLivedToken });
    console.log(`version ${config.version}, language ${config.language}, country ${config.country}, time zone ${config.time_zone}, state ${config.state}`);
    if (config.language !== EXPECTED_LANGUAGE) {
      throw new Error(`The server language is "${config.language}", not "${EXPECTED_LANGUAGE}"; check homeassistant: language in configuration.yaml.`);
    }

    const entry = await addCasaUiEntry(baseUrl, longLivedToken);

    section('Waiting for Home Assistant to finish starting');
    await waitFor(async () => (await haJson(baseUrl, '/api/config', { token: longLivedToken })).state === 'RUNNING', {
      timeoutMs: 180_000,
      intervalMs: 2000,
      describe: () => 'Home Assistant did not reach the RUNNING state within 180 s',
    });
    console.log('Running.');

    const plan = await arrangeRooms(socket, await planRoomsFromDemo(baseUrl, longLivedToken, socket));

    const directory = writeState({
      setup: {
        baseUrl,
        haVersion: socket.haVersion,
        language: config.language,
        casauiEntryId: entry.entry_id,
        rooms: plan.rooms,
        toggle: plan.toggle,
        provisionedAt: new Date().toISOString(),
      },
      auth: {
        baseUrl,
        clientId,
        username: OWNER.username,
        password,
        refreshToken: tokens.refresh_token,
        longLivedToken,
      },
    });
    section('Done');
    console.log(`setup.json and auth.json are in ${directory}.`);
    writeJobSummary({ haVersion: socket.haVersion, config, plan });
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  console.error(`\nProvisioning failed: ${error.message}`);
  process.exitCode = 1;
});
