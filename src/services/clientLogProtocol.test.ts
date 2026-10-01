import { describe, expect, it } from 'vitest';
import {
  CLIENT_LOG_LIST_TYPE,
  CLIENT_LOG_REPORT_TYPE,
  isValidClientLogListMessage,
  isValidClientLogReport,
  isValidClientLogReportMessage,
  parseClientLogListing,
} from './clientLogProtocol';
import { sampleClientLogReport } from './clientLogProtocol.fixture';

describe('client log protocol', () => {
  it('accepts a report with exactly the documented fields', () => {
    expect(isValidClientLogReport(sampleClientLogReport())).toBe(true);
    expect(isValidClientLogReport(sampleClientLogReport({ stack: null, device: 'Tabletă bucătărie', level: 'warning', kind: 'bridge' }))).toBe(true);
  });

  it.each([
    ['an unknown level', { level: 'info' }],
    ['an unknown kind', { kind: 'toast' }],
    ['an empty message', { message: '   ' }],
    ['a long message', { message: 'x'.repeat(501) }],
    ['a long stack', { stack: 'x'.repeat(2001) }],
    ['a stack of 41 lines', { stack: Array(41).fill('at f').join('\n') }],
    ['a version with a space', { version: '0.1 beta' }],
    ['a route with a query', { route: '/settings?token=abc' }],
    ['a relative route', { route: 'settings' }],
    ['a raw user agent', { user_agent: 'Mozilla/5.0 (Linux; Android 14)' }],
    ['a long device label', { device: 'x'.repeat(61) }],
    ['a zero count', { count: 0 }],
    ['a fractional count', { count: 1.5 }],
    ['a time without a zone', { first_seen: '2026-09-30T08:00:00' }],
    ['first seen after last seen', { first_seen: '2026-09-30T09:00:00.000Z' }],
    ['more than 4 KB of UTF-8', { message: 'ș'.repeat(400), stack: 'ț'.repeat(1800) }],
  ])('refuses %s', (_label, overrides) => {
    expect(isValidClientLogReport({ ...sampleClientLogReport(), ...overrides })).toBe(false);
  });

  it('refuses missing, extra and inherited fields', () => {
    const { route: _route, ...missing } = sampleClientLogReport();
    expect(isValidClientLogReport(missing)).toBe(false);
    expect(isValidClientLogReport({ ...sampleClientLogReport(), states: { 'light.x': 'on' } })).toBe(false);
    const inherited = Object.create(sampleClientLogReport());
    expect(isValidClientLogReport(inherited)).toBe(false);
  });

  it('passes a report call of 1 to 20 reports and a list call, in exactly their shapes', () => {
    const report = sampleClientLogReport();
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: [report] })).toBe(true);
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: Array(20).fill(report) })).toBe(true);
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: Array(21).fill(report) })).toBe(false);
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: [] })).toBe(false);
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: [report], user_id: 'x' })).toBe(false);
    expect(isValidClientLogReportMessage({ type: CLIENT_LOG_REPORT_TYPE, reports: [{ ...report, count: -1 }] })).toBe(false);
    expect(isValidClientLogListMessage({ type: CLIENT_LOG_LIST_TYPE })).toBe(true);
    expect(isValidClientLogListMessage({ type: CLIENT_LOG_LIST_TYPE, limit: 5 })).toBe(false);
  });

  it('reads the list answer and skips what it cannot trust', () => {
    const listing = parseClientLogListing({
      reports: [
        { ...sampleClientLogReport(), received_at: '2026-09-30T08:06:00+00:00', user_id: 'u1', user_name: 'Tabletă' },
        { kind: 'crash', message: 'no level' },
        'text',
      ],
      totals: { accepted: 3, rejected: 1, throttled: 'many' },
    });
    expect(listing?.entries).toHaveLength(1);
    expect(listing?.entries[0]).toMatchObject({ kind: 'crash', userName: 'Tabletă', receivedAt: '2026-09-30T08:06:00+00:00', count: 2 });
    expect(listing?.totals).toEqual({ accepted: 3, rejected: 1, throttled: 0 });
    expect(parseClientLogListing(null)).toBeNull();
    expect(parseClientLogListing({ reports: 'x' })).toBeNull();
  });
});
