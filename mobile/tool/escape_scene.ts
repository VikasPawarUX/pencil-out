import * as THREE from '@three';
import { SceneManager } from '@original/render/sceneManager';
import { CameraController } from '@original/render/cameraController';
import { CreatureView } from '@original/render/creatureView';
import { BOARD } from '@original/render/boardRenderer';
import { EscapeAnim } from '@original/render/animationController';
import { moveRoute } from '@original/core/moves';
import levels from '@original/levels/curatedLevels.json';

const output = document.querySelector('pre')!;
const fps = 60;
const tile = 240;
const span = 4;
const columns = 8;

try {
  const canvas = document.querySelector('canvas')!;
  const scene = new SceneManager(canvas);
  const root = new THREE.Group();
  root.rotation.y = 0.035;
  scene.scene.add(root);
  scene.renderer.setDrawingBufferSize(tile, tile, 1);
  const camera = new CameraController().camera;
  const clips = {};
  const images = {};
  const point = new THREE.Vector3();
  const projected = root.quaternion;
  const tilt = 27 * Math.PI / 180;
  const sample = { x: 0, z: 0, tx: 0, tz: 0 };

  for (const level of levels.slice(0, 2)) {
    for (const pencil of level.arrows) {
      const view = new CreatureView(pencil, level.width, level.height);
      root.add(view.group);
      const { ray } = moveRoute(level.width, level.height, pencil, 0);
      const leaveOffset = view.line.sHead + ray.length + 0.5 + BOARD.padding + 0.1;
      let left = 0;
      let ended = false;
      let index = 0;
      view.jiggle(0.07);
      view.flashTip();
      const escape = new EscapeAnim(view, leaveOffset, () => { left = index / fps; }, () => { ended = true; });
      const frames = [];
      const trail = [];
      const atlas = document.createElement('canvas');
      atlas.width = tile * columns;
      atlas.height = tile * 11;
      const ctx = atlas.getContext('2d')!;
      let lastOnPaper = 0;

      for (index = 0; index < columns * 11; index++) {
        if (index > 0) {
          escape.update(1 / fps);
          view.updateIdle(1 / fps, index / fps);
        }
        if (ended) break;
        const center = view.line.sample(view.offset + view.body.length * 0.5, sample);
        point.set(center.x, view.group.position.y, center.z).applyQuaternion(projected);
        const x = point.x;
        const y = point.z * Math.cos(tilt) - point.y * Math.sin(tilt);
        frames.push([x, y]);
        camera.left = x - span / 2;
        camera.right = x + span / 2;
        camera.top = -y + span / 2;
        camera.bottom = -y - span / 2;
        camera.updateProjectionMatrix();
        scene.render(camera);
        ctx.drawImage(canvas, (index % columns) * tile, Math.floor(index / columns) * tile);

        const tip = view.line.sample(view.offset + view.body.length - 0.03, sample);
        if (Math.abs(tip.x) <= level.width / 2 + BOARD.padding - 0.04 &&
            Math.abs(tip.z) <= level.height / 2 + BOARD.padding - 0.04) {
          lastOnPaper = index / fps;
          const last = trail.at(-1);
          const distance = last ? Math.hypot(tip.x - last[1], tip.z - last[2]) : 0;
          if (!last || distance > 0.035) {
            trail.push([index / fps, tip.x, tip.z, last ? last[3] + distance : 0]);
          }
        }
      }
      const trimmed = document.createElement('canvas');
      trimmed.width = atlas.width;
      trimmed.height = Math.ceil(frames.length / columns) * tile;
      trimmed.getContext('2d')!.drawImage(atlas, 0, 0);
      const name = 'escape-' + level.level + '-' + pencil.id;
      clips[name] = { frames, left, trail, fade: lastOnPaper + .3, color: pencil.color };
      images[name] = trimmed.toDataURL();
      root.remove(view.group);
      view.dispose();
    }
  }
  // PencilTrailAnim's alpha map, converted from Three's green-channel
  // alphaMap convention to the alpha channel used by Flutter's ImageShader.
  const texture = document.createElement('canvas');
  texture.width = 128;
  texture.height = 32;
  const graphics = texture.getContext('2d')!;
  const pixels = graphics.createImageData(128, 32);
  let seed = 7;
  for (let v = 0; v < 32; v++) {
    const edge = Math.sin(v / 31 * Math.PI);
    const streak = .75 + .25 * Math.sin(v * 1.9);
    for (let u = 0; u < 128; u++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const index = (v * 128 + u) * 4;
      pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = 255;
      pixels.data[index + 3] = Math.round(Math.max(0, Math.min(1, edge * 1.4 - .15)) *
        streak * (.7 + .3 * (seed / 4294967296)) * 255);
    }
  }
  graphics.putImageData(pixels, 0, 0);
  images.graphite = texture.toDataURL();
  output.textContent = JSON.stringify({ fps, tile, columns, span, clips, images });
} catch (error) {
  output.textContent = 'ERROR: ' + String(error) + '\n' + (error as Error).stack;
}
