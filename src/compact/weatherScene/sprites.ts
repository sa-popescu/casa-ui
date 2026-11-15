import type { CanvasFactory } from './noise';

/**
 * The few small images the scene stamps many times a frame: a raindrop's
 * streak, a drop on the glass and a snowflake. Drawn once per scene.
 */

/** A streak that is transparent at its tail (the top) and full at its head. */
export function streakSprite(factory: CanvasFactory, rgb: string): HTMLCanvasElement | null {
  const canvas = factory(4, 64);
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return null;
  const gradient = context.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, `rgba(${rgb}, 0)`);
  gradient.addColorStop(0.65, `rgba(${rgb}, 0.55)`);
  gradient.addColorStop(1, `rgba(${rgb}, 1)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 4, 64);
  return canvas;
}

/**
 * A water drop on the glass: a clear body that darkens towards its rim, where
 * real drops bend the light away, and a bright highlight up and to the left.
 */
export function beadSprite(factory: CanvasFactory): HTMLCanvasElement | null {
  const canvas = factory(48, 48);
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return null;
  const body = context.createRadialGradient(24, 27, 2, 24, 24, 23);
  body.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
  body.addColorStop(0.7, 'rgba(255, 255, 255, 0.11)');
  body.addColorStop(0.88, 'rgba(6, 12, 22, 0.24)');
  body.addColorStop(1, 'rgba(6, 12, 22, 0)');
  context.fillStyle = body;
  context.beginPath();
  context.arc(24, 24, 23, 0, Math.PI * 2);
  context.fill();
  const shine = context.createRadialGradient(17, 15, 0, 17, 15, 7);
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
  shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = shine;
  context.fillRect(8, 6, 18, 18);
  return canvas;
}

/** A soft round snowflake. */
export function flakeSprite(factory: CanvasFactory): HTMLCanvasElement | null {
  const canvas = factory(32, 32);
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return null;
  const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.85)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  return canvas;
}
