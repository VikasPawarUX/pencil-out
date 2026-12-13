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
const tile = 864;
const span = 4;
const maxFrames = 88;
const atlasWidth = 3072;
const atlasHeight = 4096;
const gutter = 2;

try {
  const canvas = document.querySelector('canvas')!;
  const scene = new SceneManager(canvas);
  const root = new THREE.Group();
  root.rotation.y = 0.035;
  scene.scene.add(root);
  scene.renderer.setDrawingBufferSize(tile, tile, 1);
  const capture = document.createElement('canvas');
  capture.width = capture.height = tile;
  const captureContext = capture.getContext('2d', { willReadFrequently: true })!;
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
      const rects = [];
      const atlas = document.createElement('canvas');
      atlas.width = atlasWidth;
      atlas.height = atlasHeight;
      const ctx = atlas.getContext('2d')!;
      let lastOnPaper = 0;
      let atlasX = gutter;
      let atlasY = gutter;
      let rowHeight = 0;
      let usedWidth = 0;

      for (index = 0; index < maxFrames; index++) {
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
        captureContext.clearRect(0, 0, tile, tile);
        captureContext.drawImage(canvas, 0, 0);
        const { data } = captureContext.getImageData(0, 0, tile, tile);
        let minX = tile;
        let minY = tile;
        let maxX = -1;
        let maxY = -1;
        for (let py = 0; py < tile; py++) {
          for (let px = 0; px < tile; px++) {
            if (data[(py * tile + px) * 4 + 3] === 0) continue;
            minX = Math.min(minX, px);
            minY = Math.min(minY, py);
            maxX = Math.max(maxX, px);
            maxY = Math.max(maxY, py);
          }
        }
        if (maxX < 0) {
          rects.push([0, 0, 0, 0, 0, 0]);
        } else {
          const w = maxX - minX + 1;
          const h = maxY - minY + 1;
          if (atlasX + w + gutter > atlasWidth) {
            atlasX = gutter;
            atlasY += rowHeight + gutter;
            rowHeight = 0;
          }
          if (atlasY + h + gutter > atlasHeight) {
            throw new Error('Escape atlas overflow at level ' + level.level + ', pencil ' + pencil.id);
          }
          ctx.drawImage(capture, minX, minY, w, h, atlasX, atlasY, w, h);
          rects.push([atlasX, atlasY, w, h, minX - tile / 2, minY - tile / 2]);
          usedWidth = Math.max(usedWidth, atlasX + w);
          atlasX += w + gutter;
          rowHeight = Math.max(rowHeight, h);
        }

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
      trimmed.width = usedWidth + gutter;
      trimmed.height = atlasY + rowHeight + gutter;
      trimmed.getContext('2d')!.drawImage(atlas, 0, 0);
      const name = 'escape-' + level.level + '-' + pencil.id;
      clips[name] = { frames, rects, left, trail, fade: lastOnPaper + .3, color: pencil.color };
      images[name] = trimmed.toDataURL();
      root.remove(view.group);
      view.dispose();
    }
  }
  output.textContent = JSON.stringify({ fps, tile, span, clips, images });
} catch (error) {
  output.textContent = 'ERROR: ' + String(error) + '\n' + (error as Error).stack;
}
