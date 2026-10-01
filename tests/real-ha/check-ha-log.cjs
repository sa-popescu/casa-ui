#!/usr/bin/env node
// Fails when the Home Assistant log holds an error from Casa UI or about it.
//
//   node tests/real-ha/check-ha-log.cjs <log file>
//
// Exit 0: none (Casa UI warnings are still printed); 1: at least one; 2: the
// log could not be read or holds no Home Assistant entry at all. In GitHub
// Actions every finding is also an annotation on the run.

const { readFileSync } = require('node:fs');
const { parseHaLog, casaUiProblems, errorCountsByLogger } = require('./support/haLog.cjs');

const IN_ACTIONS = process.env.GITHUB_ACTIONS === 'true';
// Keeps one annotation readable; the full entry is printed in the step log.
const ANNOTATION_CHARS = 1500;

function annotate(kind, entry) {
  if (!IN_ACTIONS) return;
  // Workflow commands end at a newline, so it is escaped as the runner expects.
  const text = entry.lines.join('\n').slice(0, ANNOTATION_CHARS).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${kind} title=Home Assistant log (${entry.logger})::${text}`);
}

function main() {
  const logPath = process.argv[2];
  if (!logPath) {
    console.error('Usage: node tests/real-ha/check-ha-log.cjs <log file>');
    return 2;
  }
  let text;
  try {
    text = readFileSync(logPath, 'utf8');
  } catch (error) {
    console.error(`The Home Assistant log ${logPath} could not be read: ${error.message}`);
    return 2;
  }

  const entries = parseHaLog(text);
  if (entries.length === 0) {
    console.error(`${logPath} holds no Home Assistant log entry; did Home Assistant start at all?`);
    return 2;
  }

  const { errors, warnings } = casaUiProblems(entries);
  const counts = errorCountsByLogger(entries);
  console.log(`${entries.length} log entries read from ${logPath}.`);
  if (counts.length > 0) {
    console.log('Error-level entries by logger (for context, only Casa UI ones fail the job):');
    for (const [logger, count] of counts) console.log(`  ${count} × ${logger}`);
  }

  for (const entry of warnings) {
    console.log(`\nCasa UI warning:\n${entry.lines.join('\n')}`);
    annotate('warning', entry);
  }

  if (errors.length === 0) {
    console.log('\nNo error from Casa UI in the Home Assistant log.');
    return 0;
  }
  console.error(`\n${errors.length} error(s) from Casa UI in the Home Assistant log:`);
  for (const entry of errors) {
    console.error(`\n${entry.lines.join('\n')}`);
    annotate('error', entry);
  }
  return 1;
}

process.exitCode = main();
