// The waits of the screen agent: a plain one, and one the page can end early.

export const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

// A wait the page can cut short when it wakes up, so it asks again at once.
export function wakeableSleep(ms: number, wakeRef: { current: (() => void) | null }) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(done, ms);
    function done() {
      window.clearTimeout(timer);
      if (wakeRef.current === done) wakeRef.current = null;
      resolve();
    }
    wakeRef.current = done;
  });
}
