import type { CanvasFactory } from './noise';

export type FakeContext = CanvasRenderingContext2D & { calls: string[] };

/** A 2D context that records the names of the drawing calls and draws nothing. */
export function fakeContext(): FakeContext {
  const calls: string[] = [];
  const gradient = { addColorStop: () => undefined };
  const target: Record<string | symbol, unknown> = { calls };
  return new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property];
      if (typeof property !== 'string') return undefined;
      if (property === 'createImageData') {
        return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
      }
      if (property.startsWith('create')) return () => gradient;
      return () => {
        calls.push(property);
      };
    },
    set(object, property, value) {
      object[property] = value;
      return true;
    },
  }) as unknown as FakeContext;
}

/** Canvases whose 2D context is a fakeContext(). */
export const fakeCanvasFactory: CanvasFactory = (width, height) => {
  const context = fakeContext();
  return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
};
