/**
 * A short two-note chime for a message sent with one, made with the Web Audio
 * API, so there is no sound file to fetch. A browser that has not been
 * touched since the page loaded may refuse to make any sound; the message
 * then shows silently, as it would without the chime.
 */

type AudioContextConstructor = typeof AudioContext;

// Two notes a fifth apart (A5, then E6), short and soft.
const NOTES = [
  { frequency: 880, start: 0 },
  { frequency: 1318.5, start: 0.16 },
] as const;
const NOTE_SECONDS = 0.28;
const PEAK_GAIN = 0.18;
// A browser that wants a tap first leaves resume() pending: not waited on longer.
const RESUME_WAIT_MS = 300;

let shared: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (shared) return shared;
  if (typeof window === 'undefined') return null;
  const Constructor: AudioContextConstructor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Constructor) return null;
  try {
    shared = new Constructor();
  } catch {
    return null;
  }
  return shared;
}

async function running(context: AudioContext): Promise<boolean> {
  if (context.state === 'running') return true;
  try {
    await Promise.race([
      context.resume(),
      new Promise((resolve) => setTimeout(resolve, RESUME_WAIT_MS)),
    ]);
  } catch {
    return false;
  }
  // Read again: resume() changes it, which TypeScript cannot see.
  return (context.state as AudioContextState) === 'running';
}

/** Plays the chime; false when the browser has no Web Audio or refused to make sound. */
export async function playMessageChime(): Promise<boolean> {
  const context = audioContext();
  if (!context || !(await running(context))) return false;
  try {
    const now = context.currentTime;
    for (const note of NOTES) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = now + note.start;
      oscillator.type = 'sine';
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_SECONDS);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + NOTE_SECONDS + 0.02);
    }
    return true;
  } catch (error) {
    console.warn('[CasaUI:device] the message chime could not play', error);
    return false;
  }
}
