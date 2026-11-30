import { moonIllumination } from './moonPhase';
import type { CloudLayer, SceneState } from './sceneState';

/** The stars, the sun or the moon, and the clouds drifting across. */

export function drawStars(context: CanvasRenderingContext2D, scene: SceneState, t: number) {
  for (const star of scene.stars) {
    const alpha = star.alpha * (0.62 + 0.38 * Math.sin(t * star.twinkle + star.phase));
    context.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    context.fillRect(star.x, star.y, star.size, star.size);
  }
}

export function drawSun(context: CanvasRenderingContext2D, scene: SceneState) {
  const sun = scene.def.sun;
  if (!sun) return;
  const { width, height } = scene;
  const x = width * 0.84;
  const y = height * 0.17;
  const glow = context.createRadialGradient(x, y, 0, x, y, height * (sun === 'full' ? 1.05 : 0.8));
  glow.addColorStop(0, 'rgba(255, 252, 235, 1)');
  glow.addColorStop(0.045, 'rgba(255, 245, 215, 0.95)');
  glow.addColorStop(0.09, 'rgba(255, 232, 180, 0.45)');
  glow.addColorStop(0.3, 'rgba(255, 220, 160, 0.14)');
  glow.addColorStop(1, 'rgba(255, 220, 160, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

const MOON_RADIUS = 15;

/**
 * The lit part of a moon of radius `r` at (x, y), `phase` through its month,
 * lit on the right while it waxes: the bright limb is half the disc's edge,
 * the line between day and night (the terminator) half an ellipse whose
 * width follows the phase, bulging out for a crescent and in for a gibbous.
 */
export function litPath(context: CanvasRenderingContext2D, x: number, y: number, r: number, phase: number) {
  const waxing = phase < 0.5;
  // The terminator's half-width: r at new and full moon, 0 at the quarters.
  const width = Math.abs(Math.cos(2 * Math.PI * phase)) * r;
  // Gibbous: more than half lit, the terminator bulges into the dark side.
  const gibbous = phase > 0.25 && phase < 0.75;
  context.beginPath();
  // The limb, from the top round the lit side to the bottom.
  context.arc(x, y, r, -Math.PI / 2, Math.PI / 2, !waxing);
  // The terminator, from the bottom back to the top.
  context.ellipse(x, y, Math.max(width, 0.001), r, 0, Math.PI / 2, -Math.PI / 2, waxing !== gibbous);
  context.closePath();
}

export function drawMoon(context: CanvasRenderingContext2D, scene: SceneState) {
  if (!scene.def.moon) return;
  const { phase, south } = scene.def.moonView ?? { phase: 0.5, south: false };
  const lit = moonIllumination(phase);
  const x = scene.width * 0.82;
  const y = scene.height * 0.2;
  const r = MOON_RADIUS;
  // The glow around it as bright as the part that is lit.
  if (lit > 0.02) {
    const halo = context.createRadialGradient(x, y, 0, x, y, 150);
    halo.addColorStop(0, `rgba(205, 215, 255, ${(0.3 * Math.sqrt(lit)).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(205, 215, 255, 0)');
    context.fillStyle = halo;
    context.fillRect(x - 150, y - 150, 300, 300);
  }
  // The dark part hides the stars behind it, faintly seen in the earthshine.
  context.beginPath();
  context.arc(x, y, r, 0, Math.PI * 2);
  context.fillStyle = '#0b1430';
  context.fill();
  context.fillStyle = 'rgba(150, 165, 205, 0.09)';
  context.fill();
  if (lit < 0.005) return;
  const disc = context.createRadialGradient(x - 5, y - 5, 2, x, y, r + 1);
  disc.addColorStop(0, '#fdfdff');
  disc.addColorStop(1, '#d6dbec');
  context.fillStyle = disc;
  // Seen from the south it is mirrored: the waxing moon is lit on the left,
  // as the waning one is from the north.
  litPath(context, x, y, r, south ? 1 - phase : phase);
  context.fill();
}

/** A layer twice side by side, so it covers the scene wherever it has drifted. */
export function drawLayer(context: CanvasRenderingContext2D, layer: CloudLayer, t: number) {
  const offset = (t * layer.speed) % layer.width;
  context.drawImage(layer.texture, -offset, layer.y, layer.width, layer.height);
  context.drawImage(layer.texture, -offset + layer.width, layer.y, layer.width, layer.height);
}

export function drawClouds(context: CanvasRenderingContext2D, scene: SceneState, t: number) {
  for (const layer of scene.layers) drawLayer(context, layer, t);
}
