import { describe, expect, it, vi } from 'vitest';
import { readHomeAssistantLanguage } from './useHaConnection';

describe("the installed app speaks the Home Assistant user's language", () => {
  it("takes the user's own choice first", async () => {
    const callApi = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'frontend/get_user_data' ? { value: { language: 'ro', number_format: 'language' } } : { language: 'en' },
    );
    expect(await readHomeAssistantLanguage(callApi)).toBe('ro');
    expect(callApi).toHaveBeenCalledTimes(1);
  });

  it("falls back to the server's language", async () => {
    const none = vi.fn(async (message: Record<string, unknown>) =>
      message.type === 'frontend/get_user_data' ? { value: null } : { language: 'it' },
    );
    const refused = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'frontend/get_user_data') throw new Error('unknown_command');
      return { language: 'fr' };
    });
    expect(await readHomeAssistantLanguage(none)).toBe('it');
    expect(await readHomeAssistantLanguage(refused)).toBe('fr');
  });

  it('says nothing when neither answers', async () => {
    expect(await readHomeAssistantLanguage(vi.fn(async () => null))).toBeNull();
  });
});
