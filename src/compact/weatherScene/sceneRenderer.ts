import { drawGlass } from './drawGlass';
import { drawClouds, drawMoon, drawStars, drawSun } from './drawSky';
import { drawFog, drawRain, drawSnow } from './drawWeather';
import { drawLightning, stepLightning } from './lightning';
import type { SceneState } from './sceneState';

/**
 * One frame of a scene, back to front: stars, sun or moon, clouds, the
 * storm's lightning, rain, snow, fog, and the drops on the glass. `t` is the
 * time in seconds (it moves the clouds), `dt` how long since the last frame
 * (it moves what falls); a still picture is one frame with dt 0.
 */
export function renderFrame(context: CanvasRenderingContext2D, scene: SceneState, t: number, dt: number, scale: number) {
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, scene.width, scene.height);
  drawStars(context, scene, t);
  drawSun(context, scene);
  drawMoon(context, scene);
  drawClouds(context, scene, t);
  if (scene.def.lightning) {
    stepLightning(scene, dt);
    drawLightning(context, scene, t);
  }
  drawRain(context, scene, t, dt);
  drawSnow(context, scene, t, dt);
  drawFog(context, scene, t);
  drawGlass(context, scene, t, dt);
}
