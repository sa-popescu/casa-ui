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

export function drawMoon(context: CanvasRenderingContext2D, scene: SceneState) {
  if (!scene.def.moon) return;
  const x = scene.width * 0.82;
  const y = scene.height * 0.2;
  const halo = context.createRadialGradient(x, y, 0, x, y, 150);
  halo.addColorStop(0, 'rgba(205, 215, 255, 0.3)');
  halo.addColorStop(1, 'rgba(205, 215, 255, 0)');
  context.fillStyle = halo;
  context.fillRect(x - 150, y - 150, 300, 300);
  const disc = context.createRadialGradient(x - 5, y - 5, 2, x, y, 16);
  disc.addColorStop(0, '#fdfdff');
  disc.addColorStop(1, '#d6dbec');
  context.fillStyle = disc;
  context.beginPath();
  context.arc(x, y, 15, 0, Math.PI * 2);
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
