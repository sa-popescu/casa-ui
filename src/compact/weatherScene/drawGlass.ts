import { newBead, type SceneState } from './sceneState';

// The trail of small drops a running drop leaves stops growing here.
const MAX_TRAIL = 420;

/**
 * Drops on the glass in front of the scene when it rains: they appear, sit
 * and dry, and every so often a heavy one runs down, leaving a trail of small
 * ones that dry in turn.
 */
export function drawGlass(context: CanvasRenderingContext2D, scene: SceneState, t: number, dt: number) {
  const rain = scene.def.rain;
  const sprite = scene.bead;
  if (!rain || !sprite || scene.beads.length === 0) return;
  const { width, height, rand } = scene;

  for (let index = 0; index < scene.beads.length; index += 1) {
    let bead = scene.beads[index];
    if (!bead) continue;
    bead.age += dt;
    if (bead.age > bead.life) {
      bead = newBead(scene);
      scene.beads[index] = bead;
    }
    const alpha = Math.min(1, bead.age / 0.8, (bead.life - bead.age) / 1.5);
    context.globalAlpha = Math.max(0, alpha) * 0.9;
    context.drawImage(sprite, bead.x - bead.r * 1.1, bead.y - bead.r * 1.1, bead.r * 2.2, bead.r * 2.2);
  }

  scene.nextSlide -= dt;
  if (scene.nextSlide <= 0 && scene.sliders.length < rain.sliders) {
    const [soonest, latest] = rain.slideEvery;
    scene.nextSlide = soonest + rand() * (latest - soonest);
    const y = rand() * height * 0.5;
    scene.sliders.push({ x: rand() * width, y, last: y, r: (2.6 + rand() * 2.2) * rain.beadScale, speed: 0, wobble: rand() * Math.PI * 2 });
  }
  for (let index = scene.sliders.length - 1; index >= 0; index -= 1) {
    const slider = scene.sliders[index];
    if (!slider) continue;
    slider.speed = Math.min(150, slider.speed + 55 * dt);
    slider.y += slider.speed * dt;
    slider.x += Math.sin(t * 2.6 + slider.wobble) * 6 * dt;
    if (slider.y - slider.last > 7) {
      slider.last = slider.y;
      if (scene.trail.length < MAX_TRAIL) {
        scene.trail.push({ x: slider.x + (rand() - 0.5) * 1.5, y: slider.y - slider.r, r: 0.6 + rand() * 0.9, age: 0, life: 3 + rand() * 4 });
      }
    }
    if (slider.y > height + 12) {
      scene.sliders.splice(index, 1);
      continue;
    }
    context.globalAlpha = 0.95;
    context.drawImage(sprite, slider.x - slider.r, slider.y - slider.r * 1.35, slider.r * 2, slider.r * 2.7);
  }

  for (let index = scene.trail.length - 1; index >= 0; index -= 1) {
    const drop = scene.trail[index];
    if (!drop) continue;
    drop.age += dt;
    if (drop.age > drop.life) {
      scene.trail.splice(index, 1);
      continue;
    }
    context.globalAlpha = 0.8 * (1 - drop.age / drop.life);
    context.drawImage(sprite, drop.x - drop.r, drop.y - drop.r, drop.r * 2, drop.r * 2);
  }
  context.globalAlpha = 1;
}
