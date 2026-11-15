import { drawLayer } from './drawSky';
import { hexToRgb } from './noise';
import { newDrop, type SceneState } from './sceneState';

/** What falls or hangs in the air: rain, snow and fog. */

const DROP_WIDTHS = [0.9, 1.2, 1.7] as const;
const DROP_ALPHAS = [0.13, 0.2, 0.3] as const;

/**
 * The rain: drawn in a frame turned by the wind, where every drop falls
 * straight down. In a storm the gusts change the slant and how much rain
 * there is, slowly; a flash lights the drops up.
 */
export function drawRain(context: CanvasRenderingContext2D, scene: SceneState, t: number, dt: number) {
  const rain = scene.def.rain;
  if (!rain || !scene.streak) return;
  const windy = Boolean(scene.def.wind && scene.def.wind > 1);
  const gust = windy ? 0.5 + 0.5 * Math.sin(t * 0.31) : 1;
  const angle = rain.angle + (windy ? 0.05 * Math.sin(t * 0.23) : 0.015 * Math.sin(t * 0.2));
  const shown = windy ? 0.65 + 0.35 * gust : 1;
  const flash = scene.lightning.flash;
  context.save();
  context.translate(scene.width / 2, scene.height / 2);
  context.rotate(-angle);
  for (let index = 0; index < scene.drops.length; index += 1) {
    let drop = scene.drops[index];
    if (!drop) continue;
    drop.y += drop.speed * dt;
    if (drop.y - drop.length > scene.rainRadius) {
      drop = newDrop(scene, drop.z, false);
      scene.drops[index] = drop;
    }
    if (index > scene.drops.length * shown) continue;
    const width = DROP_WIDTHS[drop.bin];
    context.globalAlpha = Math.min(0.85, DROP_ALPHAS[drop.bin] * rain.alpha * (1 + flash * 1.4));
    context.drawImage(scene.streak, drop.x - width / 2, drop.y - drop.length, width, drop.length);
  }
  context.restore();
  // The curtain of rain towards the horizon.
  const veil = context.createLinearGradient(0, scene.height * 0.3, 0, scene.height);
  veil.addColorStop(0, `rgba(${rain.color}, 0)`);
  veil.addColorStop(1, `rgba(${rain.color}, ${rain.veil})`);
  context.fillStyle = veil;
  context.fillRect(0, scene.height * 0.3, scene.width, scene.height * 0.7);
}

/** Soft flakes on several planes, swaying as they fall and drifting with the air. */
export function drawSnow(context: CanvasRenderingContext2D, scene: SceneState, t: number, dt: number) {
  if (!scene.flake) return;
  for (const flake of scene.flakes) {
    flake.y += flake.speed * dt;
    flake.x += 6 * dt;
    if (flake.y > scene.height + 6) {
      flake.y = -6;
      flake.x = scene.rand() * scene.width * 1.1 - scene.width * 0.1;
    }
    const x = flake.x + Math.sin(t * 0.7 + flake.phase) * flake.sway;
    context.globalAlpha = 0.5 + flake.z * 0.5;
    context.drawImage(scene.flake, x - flake.r * 2, flake.y - flake.r * 2, flake.r * 4, flake.r * 4);
  }
  context.globalAlpha = 1;
}

/** Slow banks of fog and a haze over everything. */
export function drawFog(context: CanvasRenderingContext2D, scene: SceneState, t: number) {
  const fog = scene.def.fog;
  if (!fog || scene.fog.length === 0) return;
  context.globalAlpha = fog.alpha;
  for (const layer of scene.fog) drawLayer(context, layer, t);
  context.globalAlpha = 1;
  const [r, g, b] = hexToRgb(fog.color);
  context.fillStyle = `rgba(${r}, ${g}, ${b}, ${(fog.alpha * 0.22).toFixed(3)})`;
  context.fillRect(0, 0, scene.width, scene.height);
}
