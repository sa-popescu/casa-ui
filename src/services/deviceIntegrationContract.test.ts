// @vitest-environment node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { must } from '../test/must';
import {
  DEVICE_APP_KINDS,
  DEVICE_BASE_STATE_KEYS,
  DEVICE_CAMERA_STATES,
  DEVICE_MAX_DIM,
  DEVICE_MAX_LOCK_SECONDS,
  DEVICE_MAX_NAME_LENGTH,
  DEVICE_MAX_SDP_LENGTH,
  DEVICE_MAX_TEXT_LENGTH,
  DEVICE_MESSAGE_TYPES,
  DEVICE_MIN_LOCK_SECONDS,
  DEVICE_PLAYBACK_STATES,
  DEVICE_REMOTE_COMMANDS,
  DEVICE_SCREEN_STATES,
} from './deviceProtocol';

// The integration (custom_components/casaui/devices.py) checks every device
// message again after the app (deviceProtocol.ts), with tables and limits of
// its own. Nothing shares them between Python and TypeScript, so this test
// reads the Python source as text, the way panelDistributionContract.test.ts
// does, and holds each value to the app's. It needs no Python to run.
// panelBridgeDevices.test.ts holds the third copy, in the bridge document.

const INTEGRATION_DIRECTORY = 'custom_components/casaui';
const DEVICES_MODULE = `${INTEGRATION_DIRECTORY}/devices.py`;
const APP_MODULE = 'src/services/deviceProtocol.ts';

// The end of a message about a value that is still there, written in a way
// the readers below do not follow.
const NEW_SHAPE = 'This test reads it as text: teach it the new shape, so the two sides stay compared.';
// A Python constant up to its value, with or without a type after the name.
const ASSIGNED = '(?:: [^=\\n]+)? = ';

// One side of a comparison: what it has, and where to go to change it.
type Side<T> = { value: T; where: string };
type Definition = { name: string; file: string; source: string };

function readProjectFile(relativePath: string): string {
  // A Windows checkout has CRLF line ends; the patterns below expect LF.
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8').replaceAll('\r\n', '\n');
}

function inApp(name: string): string {
  return `${name} (${APP_MODULE})`;
}

// ── Reading the integration ─────────────────────────────────────────────────

// Where a module gets a top-level name from: its own source, or the module of
// the integration it imports the name from. Other modules are not searched,
// because a name alone says too little there: music.py has a MAX_NAME_LENGTH
// of its own.
function findDefinition(name: string, file: string, visited: readonly string[]): Definition | null {
  if (visited.includes(file) || !existsSync(resolve(process.cwd(), file))) return null;
  const source = readProjectFile(file);
  if (new RegExp(`^(?:def ${name}\\(|${name}${ASSIGNED})`, 'm').test(source)) return { name, file, source };
  // from .tables import A, B as C: on one line, or in brackets over several.
  for (const [, moduleName, bracketed, inline] of source.matchAll(/^from \.(\w+) import (?:\(([^)]*)\)|([^(\n]+))$/gm)) {
    for (const item of (bracketed ?? inline ?? '').replace(/#.*$/gm, '').split(',')) {
      const [original, alias] = item.trim().split(/\s+as\s+/);
      if (original && (alias ?? original) === name) {
        return findDefinition(original, `${INTEGRATION_DIRECTORY}/${must(moduleName, 'a module name')}.py`, [...visited, file]);
      }
    }
  }
  return null;
}

// A name of devices.py, read where it is defined: there, or in the module it
// was moved to and is imported from.
function definitionOf(name: string): Definition {
  const definition = findDefinition(name, DEVICES_MODULE, []);
  if (!definition) {
    throw new Error(
      `${name} is not defined in ${DEVICES_MODULE}, nor in a module of the integration that file imports it from. ` +
        `Its other half is in ${APP_MODULE}. If the name or the place changed, tell this test; ` +
        'if it was removed, remove the half in the app and its row in this test too.',
    );
  }
  return definition;
}

// `NAME = value` on one line: a number, a string, a compiled pattern.
function pythonConstant(name: string): Side<string> {
  const definition = definitionOf(name);
  const where = `${definition.name} (${definition.file})`;
  const value = definition.source.match(new RegExp(`^${definition.name}${ASSIGNED}(.+)$`, 'm'))?.[1];
  if (value === undefined) throw new Error(`${where} is no longer a value on one line. ${NEW_SHAPE}`);
  return { value: value.trim(), where };
}

// A whole number, which Python may write with underscores: 30_000.
function pythonWholeNumber(name: string): Side<number> {
  const { value, where } = pythonConstant(name);
  const digits = value.match(/^(\d[\d_]*)(?:\s+#.*)?$/)?.[1];
  if (digits === undefined) throw new Error(`${where} is no longer a plain whole number: ${value}. ${NEW_SHAPE}`);
  return { value: Number(digits.replaceAll('_', '')), where };
}

// The pattern inside re.compile(r"..."), as written.
function pythonPattern(name: string): Side<string> {
  const { value, where } = pythonConstant(name);
  const pattern = value.match(/^re\.compile\(r"([^"]*)"\)(?:\s+#.*)?$/)?.[1];
  if (pattern === undefined) throw new Error(`${where} is no longer re.compile(r"...") without flags: ${value}. ${NEW_SHAPE}`);
  return { value: pattern, where };
}

// The strings of a tuple, on one line or one string to a line. A comment may
// follow an item, and a bracket inside one does not end the tuple.
function pythonStrings(name: string): Side<string[]> {
  const definition = definitionOf(name);
  const where = `${definition.name} (${definition.file})`;
  const tuple = definition.source.match(new RegExp(`^${definition.name}${ASSIGNED}\\(((?:[^)#]|#.*)*)\\)`, 'm'))?.[1];
  if (tuple === undefined) throw new Error(`${where} is no longer a tuple in round brackets. ${NEW_SHAPE}`);
  const value = tuple
    .replace(/#.*$/gm, '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const text = item.match(/^"([^"\\]*)"$/)?.[1];
      if (text === undefined) throw new Error(`${where} has an item that is not a plain string: ${item}. ${NEW_SHAPE}`);
      return text;
    });
  return { value, where };
}

// The keys clean_state takes from what a device says about itself: every
// source.get("key") in the function.
function pythonStateKeys(): Side<string[]> {
  const definition = definitionOf('clean_state');
  const where = `${definition.name} (${definition.file})`;
  // The function's lines: those after its first that are indented or empty.
  const body = definition.source.match(new RegExp(`^def ${definition.name}\\(.*\\n((?:(?:[ \\t].*)?\\n)*)`, 'm'))?.[1] ?? '';
  const keys = [...body.matchAll(/\.get\("(\w+)"/g)].map((match) => must(match[1], 'a state key'));
  if (keys.length === 0) throw new Error(`${where} reads no state key the way this test looks for one, source.get("key"). ${NEW_SHAPE}`);
  return { value: [...new Set(keys)], where: `what ${where} reads` };
}

// Every "casaui/device/..." string in the integration's modules. They are
// found by what they say and not by a name, so a command may be declared in
// any module, with a constant or without one.
function integrationMessageTypes(): Side<string[]> {
  const where = `the "casaui/device/..." strings of ${INTEGRATION_DIRECTORY}/*.py`;
  const types = readdirSync(resolve(process.cwd(), INTEGRATION_DIRECTORY))
    .filter((name) => name.endsWith('.py'))
    .flatMap((name) => [...readProjectFile(`${INTEGRATION_DIRECTORY}/${name}`).matchAll(/"(casaui\/device\/[\w/]+)"/g)])
    .map((match) => must(match[1], 'a message type'));
  if (types.length === 0) throw new Error(`There are no more ${where}. ${NEW_SHAPE}`);
  return { value: [...new Set(types)], where };
}

// ── Reading what the app keeps to itself ────────────────────────────────────

// A regular expression of the app, read where it is written and put in
// Python's spelling: a slash takes no backslash there, and a control character
// is \x1f where JavaScript writes \u001f.
function appPattern(name: string): Side<string> {
  const written = readProjectFile(APP_MODULE).match(new RegExp(`^(?:export )?const ${name} = /(.+)/;$`, 'm'))?.[1];
  if (written === undefined) {
    throw new Error(`${inApp(name)} is not written as a regular expression without flags, const ${name} = /.../; ${NEW_SHAPE}`);
  }
  return {
    value: written.replaceAll('\\/', '/').replace(/\\u00([0-9a-fA-F]{2})/g, '\\x$1'),
    where: `${inApp(name)}, put in Python's spelling,`,
  };
}

// The state keys the app lets through: its STATE_KEYS, which is not exported,
// with the exported base list it starts from.
function appStateKeys(): Side<string[]> {
  const where = inApp('STATE_KEYS');
  const list = readProjectFile(APP_MODULE).match(new RegExp(`^(?:export )?const STATE_KEYS${ASSIGNED}\\[([^\\]]*)\\]`, 'm'))?.[1];
  if (list === undefined) throw new Error(`${where} is not written as a list, const STATE_KEYS = [...]; ${NEW_SHAPE}`);
  const value = list
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .flatMap((item) => {
      if (item === '...DEVICE_BASE_STATE_KEYS') return [...DEVICE_BASE_STATE_KEYS];
      const key = item.match(/^'([^'\\]*)'$/)?.[1];
      if (key === undefined) throw new Error(`${where} has an item that is not a plain string: ${item}. ${NEW_SHAPE}`);
      return [key];
    });
  return { value, where };
}

// ── Comparing ───────────────────────────────────────────────────────────────

// The two sides as sets: fails with one line for each value only one side has,
// saying where it is missing.
function expectSameMembers(integration: Side<readonly string[]>, app: Side<readonly string[]>): void {
  const onlyIn = (one: Side<readonly string[]>, other: Side<readonly string[]>, remedy: string) =>
    one.value
      .filter((value) => !other.value.includes(value))
      .map((value) => `"${value}" is in ${one.where} but not in ${other.where}: ${remedy}`);
  const differences = [
    ...onlyIn(integration, app, 'add it to the app, or take it out of the integration.'),
    ...onlyIn(app, integration, 'add it to the integration, or take it out of the app.'),
  ];
  expect(differences, differences.join('\n')).toEqual([]);
}

function expectSameValue<T extends string | number>(integration: Side<T>, app: Side<T>): void {
  expect(
    integration.value,
    `${integration.where} is ${integration.value} and ${app.where} is ${app.value}. ` +
      'Each end checks with its own, so one refuses what the other lets through: change the side that was left behind.',
  ).toBe(app.value);
}

const TABLES: Array<[what: string, integrationName: string, appName: string, appValues: readonly string[]]> = [
  ['remote commands', 'REMOTE_COMMANDS', 'DEVICE_REMOTE_COMMANDS', DEVICE_REMOTE_COMMANDS],
  ['playback states', 'PLAYBACK_STATES', 'DEVICE_PLAYBACK_STATES', DEVICE_PLAYBACK_STATES],
  ['screen states', 'SCREEN_STATES', 'DEVICE_SCREEN_STATES', DEVICE_SCREEN_STATES],
  ['app kinds', 'APP_KINDS', 'DEVICE_APP_KINDS', DEVICE_APP_KINDS],
  ['camera states', 'CAMERA_STATES', 'DEVICE_CAMERA_STATES', DEVICE_CAMERA_STATES],
];

const LIMITS: Array<[what: string, integrationName: string, appName: string, appValue: number]> = [
  ['the darkest dim', 'MAX_DIM', 'DEVICE_MAX_DIM', DEVICE_MAX_DIM],
  ['the shortest lock', 'MIN_LOCK_SECONDS', 'DEVICE_MIN_LOCK_SECONDS', DEVICE_MIN_LOCK_SECONDS],
  ['the longest lock', 'MAX_LOCK_SECONDS', 'DEVICE_MAX_LOCK_SECONDS', DEVICE_MAX_LOCK_SECONDS],
  ['the longest name', 'MAX_NAME_LENGTH', 'DEVICE_MAX_NAME_LENGTH', DEVICE_MAX_NAME_LENGTH],
  ['the longest message text', 'MAX_TEXT_LENGTH', 'DEVICE_MAX_TEXT_LENGTH', DEVICE_MAX_TEXT_LENGTH],
  ['the longest camera offer', 'MAX_SDP_LENGTH', 'DEVICE_MAX_SDP_LENGTH', DEVICE_MAX_SDP_LENGTH],
];

// Equal text is equal behaviour only while these keep to what Python and
// JavaScript read alike: classes, counts, anchors, one lookahead. A pattern
// that grows past that needs a test of what it matches on each side.
const PATTERNS: Array<[what: string, integrationName: string, appName: string]> = [
  ['a device id', 'DEVICE_ID', 'DEVICE_ID'],
  ['a route', 'ROUTE', 'DEVICE_ROUTE'],
  ['a control character', 'CONTROL_CHARACTERS', 'CONTROL_CHARACTERS'],
  ['a camera stream', 'CAMERA_STREAM', 'CAMERA_STREAM'],
];

describe('device contract between the integration and the app', () => {
  it.each(TABLES)('knows the same %s as the app', (_what, integrationName, appName, appValues) => {
    expectSameMembers(pythonStrings(integrationName), { value: appValues, where: inApp(appName) });
  });

  it.each(LIMITS)('sets %s where the app sets it', (_what, integrationName, appName, appValue) => {
    expectSameValue(pythonWholeNumber(integrationName), { value: appValue, where: inApp(appName) });
  });

  it('names the same message types as the app', () => {
    expectSameMembers(integrationMessageTypes(), { value: DEVICE_MESSAGE_TYPES, where: inApp('DEVICE_MESSAGE_TYPES') });
  });

  it.each(PATTERNS)('writes the pattern of %s as the app does', (_what, integrationName, appName) => {
    expectSameValue(pythonPattern(integrationName), appPattern(appName));
  });

  it('reads the state keys the app lets through, and no other', () => {
    expectSameMembers(pythonStateKeys(), appStateKeys());
  });
});
