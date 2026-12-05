import { describe, expect, it } from 'vitest';
import { isValidSupervisorAskMessage, parseSupervisor, SUPERVISOR_ASK_MAX } from './supervisorProtocol';

describe('the conversation with the supervisor AI', () => {
  it('reads the questions and answers, oldest first, with the rows of what the AI did', () => {
    const state = parseSupervisor({
      enabled: true,
      journal: [{ id: 'aaaaaaaaaaaaaaaa', kind: 'ai_fix', source: 'ai', outcome: 'reported', subject: 'Gree', undoable: true }],
      chat: [
        { id: '1', at: '2026-12-05T18:31:00+00:00', role: 'person', text: 'Uită-te acum' },
        { id: '2', at: '2026-12-05T18:31:20+00:00', role: 'ai', text: 'Gata.', rows: ['aaaaaaaaaaaaaaaa', 7] },
        { id: 3, text: 'fără id' },
        { id: '4', role: 'admin', text: 'Necunoscut' },
      ],
      asking: true,
      ai: { enabled: true, active: 'ai_task.google_ai_task', calls_today: 3, daily_limit: 60 },
    });

    expect(state?.asking).toBe(true);
    expect(state?.chat).toEqual([
      { id: '1', at: '2026-12-05T18:31:00+00:00', role: 'person', text: 'Uită-te acum', rows: [] },
      { id: '2', at: '2026-12-05T18:31:20+00:00', role: 'ai', text: 'Gata.', rows: ['aaaaaaaaaaaaaaaa'] },
      { id: '4', at: null, role: 'person', text: 'Necunoscut', rows: [] },
    ]);
  });

  it('is empty and idle on an older integration', () => {
    const state = parseSupervisor({ journal: [] });
    expect(state?.chat).toEqual([]);
    expect(state?.asking).toBe(false);
  });

  it('sends only a real question, chat or fix', () => {
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask', message: 'Rezolvă\terorile\n' })).toBe(true);
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask', message: 'x', mode: 'fix' })).toBe(true);
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask', message: '' })).toBe(false);
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask', message: 'x'.repeat(SUPERVISOR_ASK_MAX + 1) })).toBe(false);
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask' })).toBe(false);
    expect(isValidSupervisorAskMessage({ type: 'casaui/ha/supervisor_ask', message: 'x', mode: 'all' })).toBe(false);
  });
});
