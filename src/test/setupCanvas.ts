// jsdom has no 2D canvas and says so on the console each time one is asked
// for. The weather scene asks for one on every Home a test draws; it copes
// with having none, so tests get none, quietly. A test that wants to see the
// drawing stubs getContext itself (src/compact/weatherScene/*.test.tsx).
// Tests that run in Node have no canvas at all, and nothing to change.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
}
