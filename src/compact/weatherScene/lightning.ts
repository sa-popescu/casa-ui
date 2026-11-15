import type { Rng } from './noise';
import { drawClouds, drawLayer } from './drawSky';
import type { Bolt, Point, SceneState } from './sceneState';

/**
 * Lightning in a storm: every few seconds a flash in two short pulses, as a
 * real one flickers, that lights the clouds from inside; a little over half
 * the time with a visible bolt that comes out of the cloud base.
 */

/** A jagged line from one point to another by midpoint displacement: rough at every scale. */
export function jagged(from: Point, to: Point, roughness: number, rand: Rng): Point[] {
  let points: Point[] = [from, to];
  let displacement = Math.hypot(to[0] - from[0], to[1] - from[1]) * roughness;
  for (let level = 0; level < 6; level += 1) {
    const next: Point[] = [];
    for (let index = 0; index < points.length - 1; index += 1) {
      const a = points[index];
      const b = points[index + 1];
      if (!a || !b) continue;
      if (index === 0) next.push(a);
      next.push([(a[0] + b[0]) / 2 + (rand() - 0.5) * displacement, (a[1] + b[1]) / 2 + (rand() - 0.5) * displacement * 0.2]);
      next.push(b);
    }
    points = next;
    displacement *= 0.52;
  }
  return points;
}

export function makeBolt(scene: Pick<SceneState, 'width' | 'height' | 'rand'>): Bolt {
  const { width, height, rand } = scene;
  const x0 = width * (0.25 + rand() * 0.55);
  const from: Point = [x0, height * 0.02];
  const to: Point = [x0 + (rand() - 0.5) * width * 0.25, height * (0.6 + rand() * 0.25)];
  const main = jagged(from, to, 0.32, rand);
  const branches: Point[][] = [];
  const count = 2 + Math.floor(rand() * 3);
  for (let index = 0; index < count; index += 1) {
    const start = main[Math.floor(main.length * (0.15 + rand() * 0.5))];
    if (!start) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const end: Point = [start[0] + side * width * (0.04 + rand() * 0.1), start[1] + height * (0.1 + rand() * 0.18)];
    branches.push(jagged(start, end, 0.4, rand));
  }
  return { x: x0, main, branches };
}

/** How bright the flash is at an age (seconds since the strike), or null once it is over. */
export function flashAt(age: number): number | null {
  if (age < 0.08) return 1 - (age / 0.08) * 0.45;
  if (age < 0.13) return 0.22;
  if (age < 0.25) return 0.85 - ((age - 0.13) / 0.12) * 0.5;
  if (age < 0.65) return 0.35 * (1 - (age - 0.25) / 0.4);
  return null;
}

/** Moves the storm on by dt: a new strike when one is due, the flash as it fades. */
export function stepLightning(scene: SceneState, dt: number) {
  const lightning = scene.lightning;
  lightning.nextStrike -= dt;
  if (lightning.nextStrike <= 0) {
    lightning.age = 0;
    lightning.nextStrike = 3.5 + scene.rand() * 7;
    lightning.bolt = scene.rand() < 0.6 ? makeBolt(scene) : null;
    lightning.boltX = lightning.bolt ? lightning.bolt.x : scene.width * (0.2 + scene.rand() * 0.6);
  }
  lightning.flash = 0;
  if (lightning.age >= 0) {
    lightning.age += dt;
    const flash = flashAt(lightning.age);
    if (flash === null) {
      lightning.age = -1;
      lightning.bolt = null;
    } else {
      lightning.flash = flash;
    }
  }
}

function strokePath(context: CanvasRenderingContext2D, points: readonly Point[]) {
  const first = points[0];
  if (!first) return;
  context.beginPath();
  context.moveTo(first[0], first[1]);
  for (const point of points.slice(1)) context.lineTo(point[0], point[1]);
  context.stroke();
}

function drawBolt(context: CanvasRenderingContext2D, bolt: Bolt, flash: number) {
  const brightness = Math.min(1, flash + 0.2);
  context.save();
  context.globalCompositeOperation = 'lighter';
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.shadowColor = 'rgba(170, 185, 255, 0.8)';
  context.shadowBlur = 22;
  context.strokeStyle = `rgba(170, 185, 255, ${(0.22 * brightness).toFixed(3)})`;
  context.lineWidth = 6;
  strokePath(context, bolt.main);
  context.shadowBlur = 6;
  context.strokeStyle = `rgba(246, 248, 255, ${brightness.toFixed(3)})`;
  context.lineWidth = 1.5;
  strokePath(context, bolt.main);
  context.lineWidth = 0.8;
  context.strokeStyle = `rgba(235, 240, 255, ${(0.7 * brightness).toFixed(3)})`;
  for (const branch of bolt.branches) strokePath(context, branch);
  context.restore();
}

/** The bolt, half hidden again by the near clouds, then the light it throws. */
export function drawLightning(context: CanvasRenderingContext2D, scene: SceneState, t: number) {
  const { flash, bolt, boltX, age } = scene.lightning;
  if (flash <= 0) return;
  if (bolt && age < 0.3) {
    drawBolt(context, bolt, flash);
    const near = scene.layers[scene.layers.length - 1];
    if (near && scene.layers.length > 1) {
      context.save();
      context.globalAlpha = 0.55;
      drawLayer(context, near, t);
      context.restore();
    }
  }
  const { width, height } = scene;
  context.save();
  context.globalCompositeOperation = 'lighter';
  const light = context.createRadialGradient(boltX, height * 0.12, 0, boltX, height * 0.12, width * 0.75);
  light.addColorStop(0, `rgba(185, 195, 235, ${(0.42 * flash).toFixed(3)})`);
  light.addColorStop(1, 'rgba(185, 195, 235, 0)');
  context.fillStyle = light;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 0.45 * flash;
  drawClouds(context, scene, t);
  context.restore();
}
