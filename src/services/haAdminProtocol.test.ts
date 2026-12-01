import { describe, expect, it } from 'vitest';
import { parseHaBackupDownload, parseHaIntegrations, parseHaRepairs } from './haAdminProtocol';
import { sortIntegrations } from '../pages/settings/homeAssistant/HaIntegrationsPage';
import { backupLocationLabel, backupSize } from '../pages/settings/homeAssistant/HaBackupsPage';
import { plainRepairText } from '../pages/settings/homeAssistant/HaRepairsPage';

const row = (entry_id: string, name: string, state: string, disabled_by: string | null = null) => ({
  entry_id, domain: name.toLowerCase(), name, title: name, state, disabled_by,
});

describe('Home Assistant settings answers', () => {
  it('lists the integrations that do not work first, the disabled ones last', () => {
    const entries = parseHaIntegrations({
      entries: [row('a', 'Alpha', 'loaded'), row('b', 'Beta', 'setup_error'), row('c', 'Cast', 'loaded', 'user'), row('d', 'Delta', 'setup_retry'), { nope: 1 }],
    });
    expect(sortIntegrations(entries ?? []).map((entry) => entry.entryId)).toEqual(['b', 'd', 'a', 'c']);
    expect(parseHaIntegrations({})).toBeNull();
  });

  it('keeps only https links of a repair and drops what has no id', () => {
    const repairs = parseHaRepairs({
      issues: [
        { domain: 'zha', issue_id: 'x', learn_more_url: 'javascript:alert(1)' },
        { domain: 'zha', issue_id: 'y', learn_more_url: 'https://www.home-assistant.io/x' },
        { domain: 'zha' },
      ],
    });
    expect(repairs?.map((repair) => [repair.issueId, repair.learnMoreUrl])).toEqual([
      ['x', null],
      ['y', 'https://www.home-assistant.io/x'],
    ]);
    expect(plainRepairText('See [the docs](https://x) and **this**.')).toBe('See the docs and this.');
  });

  it('accepts only a signed backup download address', () => {
    expect(parseHaBackupDownload({ path: '/api/backup/download/abc?agent_id=hassio.local&authSig=x' })).toBe(
      '/api/backup/download/abc?agent_id=hassio.local&authSig=x',
    );
    expect(parseHaBackupDownload({ path: 'https://evil.example/x' })).toBeNull();
  });

  it('words sizes and locations', () => {
    const format = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat('en', options).format(value);
    expect(backupSize(1536 * 1024 * 1024, format)).toBe('1.5 GB');
    expect(backupSize(null, format)).toBe('');
    expect(backupLocationLabel('hassio.local', 'This machine')).toBe('This machine');
    expect(backupLocationLabel('google_drive', 'This machine')).toBe('google_drive');
  });
});
