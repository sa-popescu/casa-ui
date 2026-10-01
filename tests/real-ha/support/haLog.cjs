// Reads a Home Assistant log (docker logs or home-assistant.log) into entries
// and finds the ones that concern Casa UI.
//
// A log line looks like
//   2026-09-30 10:00:00.123 ERROR (MainThread) [custom_components.casaui.radio] message
// and the lines after it without a timestamp (a traceback) belong to it.

const ENTRY_START = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?) (DEBUG|INFO|WARNING|ERROR|CRITICAL) \(([^)]*)\) \[([^\]]+)\] ?(.*)$/;
const CASAUI_LOGGER = /^custom_components\.casaui(?:\.|$)/;
// Another logger reporting on Casa UI: "Error setting up entry Casa UI for
// casaui", a traceback through custom_components/casaui, a blocking call
// detected in it, a failed request to /api/casaui/... or /casaui_static/...
const MENTIONS_CASAUI = /custom_components[/.\\]casaui\b|\bcasaui(?:_static)?\b/i;
const FAILING_LEVELS = new Set(['ERROR', 'CRITICAL']);
// docker logs keeps the colours Home Assistant writes to a terminal.
// eslint-disable-next-line no-control-regex -- matching the escape character is the point
const ANSI_ESCAPE = /\x1b\[[0-9;]*[A-Za-z]/g;

/** The log as entries: { time, level, thread, logger, message, lines }. Lines before the first entry are dropped. */
function parseHaLog(text) {
  const entries = [];
  let current = null;
  // docker logs can carry carriage returns; the s6 supervisor's own lines
  // have no timestamp and land in no entry before the first one.
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(ANSI_ESCAPE, '');
    const match = ENTRY_START.exec(line);
    if (match) {
      current = {
        time: match[1],
        level: match[2],
        thread: match[3],
        logger: match[4],
        message: match[5],
        lines: [line],
      };
      entries.push(current);
    } else if (current && line.length > 0) {
      current.lines.push(line);
    }
  }
  return entries;
}

function concernsCasaUi(entry) {
  return CASAUI_LOGGER.test(entry.logger) || entry.lines.some((line) => MENTIONS_CASAUI.test(line));
}

/**
 * The entries that fail the job (an error or worse from Casa UI or about it)
 * and the warnings worth showing (a blocking call, a deprecation), which do not.
 */
function casaUiProblems(entries) {
  const errors = [];
  const warnings = [];
  for (const entry of entries) {
    if (!concernsCasaUi(entry)) continue;
    if (FAILING_LEVELS.has(entry.level)) errors.push(entry);
    // Home Assistant warns about every custom integration once at startup;
    // that line says nothing about Casa UI itself.
    else if (entry.level === 'WARNING' && !/which has not been tested by Home Assistant/.test(entry.message)) {
      warnings.push(entry);
    }
  }
  return { errors, warnings };
}

/** Error-level entries per logger, for a one-line overview of the rest of the log. */
function errorCountsByLogger(entries) {
  const counts = new Map();
  for (const entry of entries) {
    if (!FAILING_LEVELS.has(entry.level)) continue;
    counts.set(entry.logger, (counts.get(entry.logger) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1]);
}

module.exports = {
  parseHaLog,
  concernsCasaUi,
  casaUiProblems,
  errorCountsByLogger,
};
